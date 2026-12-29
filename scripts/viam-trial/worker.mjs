import { Console } from 'node:console'
import { Writable } from 'node:stream'
import { sdk } from './sdk.mjs'
import { failureKinds } from './diagnostics.mjs'

// A child can be killed independently even if a native call never settles.
const quiet = new Writable({ write(_chunk, _encoding, done) { done() } })
globalThis.console = new Console({ stdout: quiet, stderr: quiet })
const send = message => { if (process.connected) process.send(message) }
let machine, client, initialized = false, reading = false, stopping = false
const reported = new Set()
function report(error) {
  for (const kind of failureKinds(error)) if (!reported.has(kind)) {
    reported.add(kind)
    send({ type: 'diagnostic', kind })
  }
}
globalThis.console.debug = (...args) => { for (const arg of args) report(arg) }
function fail(error) {
  report(error)
  send({ type: 'failed' })
}
process.on('uncaughtException', () => process.exit(2))
process.on('unhandledRejection', () => process.exit(2))
process.on('disconnect', () => process.exit(0))
process.on('message', async message => {
  try {
    if (message?.type === 'init' && !initialized) {
      initialized = true
      const { host, arm, credentials } = message.input
      const VIAM = await sdk()
      if (stopping) return
      machine = await VIAM.createRobotClient({ host, credentials,
        signalingAddress: 'https://app.viam.com:443', dialTimeoutMs: 5000,
        reconnectMaxAttempts: 1, reconnectMaxWait: 500 })
      if (stopping) return
      client = new VIAM.ArmClient(machine, arm)
      send({ type: 'ready', rss: process.memoryUsage().rss })
    } else if (message?.type === 'read' && client && !reading && !stopping) {
      reading = true
      try {
        const result = await client.getJointPositions({}, {
          headers: {}, timeoutMs: 1250, signal: AbortSignal.timeout(1500) })
        const values = result?.values
        if (!Array.isArray(values) || !values.length || !values.every(Number.isFinite))
          throw new Error('invalid sample')
        send({ type: 'sample', id: message.id, values, rss: process.memoryUsage().rss })
      } finally { reading = false }
    } else if (message?.type === 'shutdown' && !stopping) {
      stopping = true
      try { if (machine) await machine.disconnect() }
      finally { process.exit(0) }
    }
  } catch (error) { fail(error) }
})
