import { fork, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { FailureKind, FromWorker, Reading, ToWorker } from './viam-messages.ts'

const workerPath = fileURLToPath(new URL('./viam-worker.ts', import.meta.url))

/** Credentials go over the private IPC channel, never in arguments or the environment. */
export function spawnWorker(): ChildProcess {
  return fork(workerPath, [], { execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
}

export interface Timing {
  periodMs: number
  readMs: number
  startMs: number
  retryMs: number
  maxRetryMs: number
  stopMs: number
}
export const timing: Timing = { periodMs: 100, readMs: 3000, startMs: 12_000, retryMs: 500, maxRetryMs: 5000, stopMs: 1500 }

export function post(child: ChildProcess, message: ToWorker) {
  if (child.connected) child.send(message, () => {})
}

/** Ends a worker and waits until it is gone, so two of them never hold one robot. */
export async function stopWorker(child: ChildProcess, stopMs: number) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return
  const exited = new Promise<void>(resolve => child.once('exit', () => resolve()))
  post(child, { type: 'shutdown' })
  const force = setTimeout(() => child.kill('SIGKILL'), stopMs)
  await exited
  clearTimeout(force)
}

export interface ConnectionEvents {
  readings(readings: Reading[]): void
  message(message: Extract<FromWorker, { type: 'components' | 'logs' }>): void
  /** The connection is down. Pivot retries unless the key was refused. */
  down(kind: FailureKind): void
}

/** Keeps one worker reading one robot, and replaces a worker that fails or hangs. */
export function connectRobot(start: Extract<ToWorker, { type: 'connect' }>, events: ConnectionEvents,
  spawn: () => ChildProcess, times: Timing) {
  let closed = false, child: ChildProcess | undefined, timer: NodeJS.Timeout | undefined
  let retryMs = times.retryMs, nextId = 0

  function launch() {
    if (closed) return
    const worker = spawn()
    child = worker
    let pending = 0, startedAt = 0, failures = 0, kind: FailureKind = 'other', ended = false
    let watchdog = setTimeout(() => worker.kill('SIGKILL'), times.startMs)
    const read = () => {
      pending = ++nextId
      startedAt = performance.now()
      watchdog = setTimeout(() => worker.kill('SIGKILL'), times.readMs)
      post(worker, { type: 'read', id: pending })
    }
    // One request at a time. A slow robot gets a slower rate instead of a queue.
    const again = () => { timer = setTimeout(read, Math.max(0, times.periodMs - (performance.now() - startedAt))) }
    worker.on('message', raw => {
      if (closed || ended) return
      const message = raw as FromWorker
      if (message.type === 'ready') { clearTimeout(watchdog); read() }
      else if (message.type === 'components' || message.type === 'logs') events.message(message)
      else if (message.type === 'failed') { kind = message.kind; worker.kill('SIGKILL') }
      else if ((message.type === 'sample' || message.type === 'read-failed') && message.id === pending) {
        clearTimeout(watchdog)
        pending = 0
        if (message.type === 'sample') {
          failures = 0
          retryMs = times.retryMs
          events.readings(message.readings)
        } else if (++failures >= 3) { worker.kill('SIGKILL'); return }
        again()
      }
    })
    const end = () => {
      if (ended) return
      ended = true
      clearTimeout(watchdog)
      clearTimeout(timer)
      if (closed) return
      events.down(kind)
      if (kind === 'key') return
      timer = setTimeout(launch, retryMs)
      retryMs = Math.min(retryMs * 2, times.maxRetryMs)
    }
    worker.once('exit', end)
    worker.once('error', () => { if (!worker.pid) end() })
    post(worker, start)
  }
  launch()
  return {
    async close() {
      closed = true
      clearTimeout(timer)
      if (child) await stopWorker(child, times.stopMs)
    },
  }
}
