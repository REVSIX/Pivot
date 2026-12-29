import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const workerPath = fileURLToPath(new URL('./worker.mjs', import.meta.url))
const diagnosticKinds = new Set(['resource-unavailable','javascript-client-error','authentication',
  'permission','not-found','method-unsupported','invalid-request','no-joint-positions',
  'invalid-joint-sample','timeout','network-or-machine-unavailable','tls','grpc-transport','webrtc','unknown'])

// Only one child and one outstanding RPC. Secrets are sent over the private IPC
// channel, never via argv/env, and the child's raw stdout/stderr is discarded.
export function createSupervisor({ input, emit, startupMs = 8000, readMs = 3000,
  retryMs = 500, stopMs = 1500, spawn = () => fork(workerPath, [],
    { execArgv: [], stdio: ['ignore','ignore','ignore','ipc'] }) }) {
  let current, closed = false, nextStart = 0, nextId = 0, starts = 0
  let firstRss = null, lastRss = null, peakRss = null
  const reported = new Set()
  const event = (name, fields = {}) => emit({ event: name, at: new Date().toISOString(), ...fields })
  function memory(rss) {
    if (!Number.isSafeInteger(rss) || rss < 0) return
    firstRss ??= rss
    lastRss = rss
    peakRss = Math.max(peakRss ?? 0, rss)
  }
  function settle(record, error, value) {
    const pending = record.pending
    if (!pending) return
    record.pending = undefined
    clearTimeout(pending.timer)
    if (error) pending.reject(error)
    else pending.resolve(value)
  }
  function retire(record, reason, error = new Error('worker unavailable')) {
    if (record.retiring) return
    record.retiring = true
    record.ready = false
    clearTimeout(record.startTimer)
    settle(record, error)
    event('worker-retired', { reason })
    // Do not start another child until the OS confirms this one exited.
    try { record.child.kill() } catch { /* exit/error event owns reaping */ }
  }
  function send(record, message) {
    try {
      record.child.send(message, error => {
        if (error && current === record && !closed) retire(record, 'ipc-error')
      })
    } catch { if (!closed) retire(record, 'ipc-error') }
  }
  function start() {
    let child
    try { child = spawn() } catch {
      nextStart = Date.now() + retryMs
      event('worker-start-failed')
      return
    }
    const record = { child, ready: false, retiring: false }
    record.exited = new Promise(resolve => { record.resolveExit = resolve })
    current = record
    starts++
    event('worker-start', { attempt: starts })
    function exited() {
      clearTimeout(record.startTimer)
      settle(record, new Error('worker exited'))
      if (current === record) {
        current = undefined
        nextStart = Date.now() + retryMs
      }
      record.resolveExit()
    }
    child.once('exit', exited)
    child.on('error', () => {
      if (!child.pid) exited()
      else if (!closed) retire(record, 'process-error')
    })
    child.on('message', message => {
      if (current !== record || record.retiring || closed || !message) return
      if (message.type === 'diagnostic' && diagnosticKinds.has(message.kind)) {
        if (!reported.has(message.kind)) {
          reported.add(message.kind)
          event('worker-diagnostic', { kind: message.kind })
        }
      } else if (message.type === 'ready' && !record.ready) {
        clearTimeout(record.startTimer)
        memory(message.rss)
        record.ready = true
        event('worker-ready')
      } else if (message.type === 'sample' && record.ready && record.pending?.id === message.id) {
        if (!Array.isArray(message.values) || !message.values.length ||
            !message.values.every(Number.isFinite)) {
          retire(record, 'invalid-sample')
          return
        }
        memory(message.rss)
        settle(record, null, { values: message.values })
      } else if (message.type === 'failed') retire(record, 'sdk-failure')
    })
    record.startTimer = setTimeout(() => retire(record, 'startup-timeout'), startupMs)
    send(record, { type: 'init', input })
  }
  async function read() {
    if (closed) throw new Error('supervisor closed')
    if (!current && Date.now() >= nextStart) start()
    const record = current
    if (!record?.ready || record.retiring) throw new Error('worker unavailable')
    if (record.pending) throw new Error('read already pending')
    return new Promise((resolve, reject) => {
      const id = ++nextId
      const timer = setTimeout(() => retire(record, 'read-timeout', new Error('read timeout')), readMs)
      record.pending = { id, resolve, reject, timer }
      send(record, { type: 'read', id })
    })
  }
  async function waitExit(record, ms) {
    let timer
    try {
      return await Promise.race([record.exited.then(() => true),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), ms) })])
    } finally { clearTimeout(timer) }
  }
  async function close() {
    closed = true
    const record = current
    if (!record) return
    clearTimeout(record.startTimer)
    settle(record, new Error('supervisor closed'))
    if (!record.retiring) send(record, { type: 'shutdown' })
    if (await waitExit(record, stopMs)) return
    try { record.child.kill() } catch { /* check exit below */ }
    if (!await waitExit(record, stopMs)) throw new Error('worker did not exit')
  }
  return { read, close, metrics: () => ({ workerStarts: starts,
    workerRestarts: Math.max(0, starts - 1),
    workerRss: { first: firstRss, last: lastRss, peak: peakRss } }) }
}
