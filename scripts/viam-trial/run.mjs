import { createInterface } from 'node:readline/promises'
import { Console } from 'node:console'
import { Writable } from 'node:stream'
import { mkdtemp, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { pollJoints } from './poll.mjs'
import { sdk } from './sdk.mjs'
import { createSupervisor } from './supervisor.mjs'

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

// Only the standalone native probe and final cleanup need this outer watchdog.
// The live SDK runs in a child owned by the supervisor.
function watchdog(ms, event) {
  return setTimeout(() => {
    emit({ event, at: new Date().toISOString() })
    process.exit(2)
  }, ms)
}

let supervisor, workbench, root, phase = 'startup'
let exitCode = 1
try {
  const args = process.argv.slice(2)
  const probe = args.length === 1 && args[0] === '--probe'
  const seconds = args.length === 0 ? 1800 : Number(args[1])
  if (!probe && args.length !== 0 && (args.length !== 2 || args[0] !== '--seconds' ||
    !Number.isInteger(seconds) || seconds < 1 || seconds > 3600)) throw new Error('invalid arguments')
  if (probe) {
    const importTimer = watchdog(20000, 'sdk-load-timeout')
    try { await sdk() } finally { clearTimeout(importTimer) }
    emit({ event: 'sdk-loaded', node: process.version, platform: process.platform, arch: process.arch,
      versions: { sdk: '0.81.1', connectNode: '1.7.0', datachannel: '0.33.7' } })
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
    const input = await readInputs()
    phase = 'service-start'
    // Run the actual workbench in the parent, with an empty temporary root.
    // No credential-bearing HTTP routes, no project writes, and no UI changes.
    root = await mkdtemp(path.join(tmpdir(), 'pivot-viam-trial-'))
    const { createWorkbench } = await import('../../server/app.ts')
    workbench = await createWorkbench({ root })
    workbench.server.listen(0, '127.0.0.1')
    await once(workbench.server, 'listening')
    phase = 'poll'
    emit({ event: 'trial-start', robot: 'simulated (operator confirmed)', readOnly: true,
      at: new Date().toISOString(), durationSeconds: seconds, node: process.version,
      versions: { sdk: '0.81.1', connectNode: '1.7.0', datachannel: '0.33.7' } })
    supervisor = createSupervisor({ input, emit })
    const result = await pollJoints({
      durationMs: seconds * 1000, emit, signal: abort.signal, read: supervisor.read,
    })
    emit({ event: 'summary', ...result, ...supervisor.metrics() })
    exitCode = result.samples > 0 && !result.interrupted ? 0 : 1
  }
} catch (error) {
  emit({ event: 'failed', phase })
} finally {
  const timer = watchdog(10000, 'cleanup-timeout')
  try {
    if (supervisor) await supervisor.close()
    if (workbench) await workbench.close()
    if (root) await rmdir(root)
  } catch {
    emit({ event: 'cleanup-failed' })
    exitCode = 1
  } finally { clearTimeout(timer) }
}
process.exit(exitCode)
