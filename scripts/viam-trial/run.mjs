import { createInterface } from 'node:readline/promises'
import { Console } from 'node:console'
import { Writable } from 'node:stream'
import { mkdtemp, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { pollJoints } from './poll.mjs'
import { failureKinds, safeErrorInfo } from './diagnostics.mjs'

const emit = value => process.stdout.write(JSON.stringify(value) + '\n')
const abort = new AbortController()
const stop = () => abort.abort()
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
for (const event of ['uncaughtException', 'unhandledRejection']) {
  process.on(event, () => {
    emit({ event: 'unexpected-sdk-failure', kind: event })
    process.exit(2)
  })
}

// SDK console output may contain request context. Only emit our fixed-schema data.
const quiet = new Writable({ write(_chunk, _encoding, done) { done() } })
globalThis.console = new Console({ stdout: quiet, stderr: quiet })
const reported = new Set()
function reportConnectionError(error) {
  for (const kind of failureKinds(error)) {
    if (!reported.has(kind)) {
      reported.add(kind)
      emit({ event: 'connect-diagnostic', kind })
    }
  }
}
// The SDK retries and reports errors through console.debug. Inspect exclusively
// for fixed classifications; never print any SDK-provided values.
globalThis.console.debug = (...args) => {
  if (phase === 'connect') for (const arg of args) reportConnectionError(arg)
}

async function readInputs() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('interactive terminal required')
  const hidden = new Writable({ write(_chunk, _encoding, done) { done() } })
  const input = createInterface({ input: process.stdin, output: hidden, terminal: true, historySize: 0 })
  input.on('SIGINT', stop)
  async function ask(prompt) {
    process.stdout.write(prompt)
    try { return (await input.question('', { signal: abort.signal })).trim() }
    finally { process.stdout.write('\n') }
  }
  try {
    if (await ask('Use ONLY a simulated Viam machine. Type SIMULATED (hidden): ') !== 'SIMULATED')
      throw new Error('simulation confirmation required')
    const host = await ask('Viam machine host (hidden): ')
    const arm = await ask('Arm component name (hidden): ')
    const authEntity = await ask('API key ID (hidden): ')
    const payload = await ask('API key secret (hidden): ')
    if (!/^[a-z0-9.-]+\.viam\.cloud$/i.test(host) || !arm || !authEntity || !payload)
      throw new Error('invalid input')
    return { host, arm, credentials: { type: 'api-key', authEntity, payload } }
  } finally { input.close() }
}

async function sdk() {
  const wrtc = await import('node-datachannel/polyfill')
  const { createGrpcTransport } = await import('@connectrpc/connect-node')
  globalThis.VIAM = { GRPC_TRANSPORT_FACTORY: options => createGrpcTransport({ httpVersion: '2', ...options }) }
  for (const name of Object.keys(wrtc)) if (name !== 'default') globalThis[name] = wrtc[name]
  if (typeof globalThis.RTCPeerConnection !== 'function') throw new Error('WebRTC missing')
  return import('@viamrobotics/sdk')
}

// A watchdog bounds the whole process if a native call ignores its own cancellation.
// Never start an overlapping read when the SDK has not settled.
function watchdog(ms, event) {
  return setTimeout(() => {
    emit({ event, at: new Date().toISOString() })
    process.exit(2)
  }, ms)
}

let machine, workbench, root, phase = 'sdk-load'
let exitCode = 1
try {
  const args = process.argv.slice(2)
  const probe = args.length === 1 && args[0] === '--probe'
  const seconds = args.length === 0 ? 1800 : Number(args[1])
  if (!probe && args.length !== 0 && (args.length !== 2 || args[0] !== '--seconds' ||
    !Number.isInteger(seconds) || seconds < 1 || seconds > 3600)) throw new Error('invalid arguments')
  const importTimer = watchdog(20000, 'sdk-load-timeout')
  let VIAM
  try { VIAM = await sdk() } finally { clearTimeout(importTimer) }
  emit({ event: 'sdk-loaded', node: process.version, platform: process.platform, arch: process.arch,
    versions: { sdk: '0.81.1', connectNode: '1.7.0', datachannel: '0.33.7' } })
  if (probe) {
    phase = 'native-offer'
    const timer = watchdog(10000, 'native-offer-timeout')
    const peer = new globalThis.RTCPeerConnection({ iceServers: [] })
    try {
      peer.createDataChannel('pivot-trial')
      const offer = await peer.createOffer()
      if (offer.type !== 'offer' || !offer.sdp) throw new Error('native offer missing')
      emit({ event: 'native-offer-created' })
    } finally { peer.close(); clearTimeout(timer) }
    exitCode = 0
  } else {
    phase = 'input'
    const { host, arm, credentials } = await readInputs()
    phase = 'service-start'
    // Run the actual workbench in this same Node process, with an empty temporary root.
    // No credential-bearing HTTP routes, no project writes, and no UI changes.
    root = await mkdtemp(path.join(tmpdir(), 'pivot-viam-trial-'))
    const { createWorkbench } = await import('../../server/app.ts')
    workbench = await createWorkbench({ root })
    workbench.server.listen(0, '127.0.0.1')
    await once(workbench.server, 'listening')
    phase = 'connect'
    const connectTimer = watchdog(30000, 'connect-timeout')
    try {
      machine = await VIAM.createRobotClient({ host, credentials,
        signalingAddress: 'https://app.viam.com:443', dialTimeoutMs: 10000,
        reconnectMaxAttempts: 120, reconnectMaxWait: 1000 })
    } finally { clearTimeout(connectTimer) }
    const client = new VIAM.ArmClient(machine, arm)
    phase = 'poll'
    emit({ event: 'connected', robot: 'simulated (operator confirmed)', readOnly: true,
      at: new Date().toISOString(), durationSeconds: seconds })
    // Compare resource discovery and the SDK's default read options with the
    // bounded polling options. Only booleans, counts and fixed error categories
    // leave the process.
    async function check(name, read, summarize) {
      const timer = watchdog(5000, 'startup-read-timeout')
      try {
        const value = await read()
        emit({ event: 'startup-check', check: name, ok: true, ...summarize(value) })
        return value
      } catch (error) {
        emit({ event: 'startup-check', check: name, ok: false, ...safeErrorInfo(error) })
      } finally { clearTimeout(timer) }
    }
    const resources = await check('resource-names', () => machine.resourceNames(), values => ({
      armCount: values.filter(value => value.subtype === 'arm').length,
      selectedArmFound: values.some(value => value.subtype === 'arm' && value.name === arm),
    }))
    if (resources && !resources.some(value => value.subtype === 'arm' && value.name === arm))
      throw new Error('selected arm unavailable')
    await check('end-position-default', () => client.getEndPosition(), () => ({}))
    await check('joints-default', () => client.getJointPositions(), result => ({
      jointCount: Array.isArray(result?.values) ? result.values.length : null,
    }))
    const readIssues = new Set()
    const result = await pollJoints({
      onReadError: error => {
        const kinds = failureKinds(error)
        for (const kind of kinds.length ? kinds : ['unknown']) {
          if (!readIssues.has(kind)) {
            readIssues.add(kind)
            emit({ event: 'read-diagnostic', kind, ...safeErrorInfo(error) })
          }
        }
      },
      durationMs: seconds * 1000, emit, signal: abort.signal,
      read: async () => {
        const timer = watchdog(3000, 'read-did-not-settle')
        try { return await client.getJointPositions({}, { headers: {}, timeoutMs: 1250, signal: AbortSignal.timeout(1500) }) }
        finally { clearTimeout(timer) }
      },
    })
    emit({ event: 'summary', ...result })
    exitCode = result.samples > 0 && !result.interrupted ? 0 : 1
  }
} catch (error) {
  if (phase === 'connect') {
    reportConnectionError(error)
    if (!reported.size) emit({ event: 'connect-diagnostic', kind: 'unknown' })
  }
  emit({ event: 'failed', phase })
} finally {
  const timer = watchdog(10000, 'cleanup-timeout')
  try {
    if (machine) await machine.disconnect()
    if (workbench) await workbench.close()
    if (root) await rmdir(root)
  } catch {
    emit({ event: 'cleanup-failed' })
    exitCode = 1
  } finally { clearTimeout(timer) }
}
process.exit(exitCode)
