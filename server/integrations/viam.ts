import type { ChildProcess } from 'node:child_process'
import { Fault, inside } from '../workspace.ts'
import type { Integration } from './index.ts'
import type { FromWorker, Reading, ViamCredentials, ViamEndpoints, ViamTarget } from './viam-messages.ts'
import { connectRobot, post, spawnWorker, stopWorker, timing, type Timing } from './viam-connection.ts'
import { STALE_MS, type IntegrationSummary, type RobotConnection, type RobotLog, type RobotMachine, type ViamStatus } from '../../shared/integrations.ts'

const MAX_LOGS = 500

export interface ViamOptions {
  root: string
  ingest(folder: string, readings: Reading[]): void
  endpoints?: ViamEndpoints
  /** Addresses that may receive the key. */
  address?: RegExp
  spawn?: () => ChildProcess
  timing?: Partial<Timing>
  /** Disconnect when no window has asked for the status for this long. */
  idleMs?: number
  listMs?: number
  /** Tests replace this, so a developer's own key is never used. */
  env?: NodeJS.ProcessEnv
}

type Live = RobotConnection & { lastReading: number; recent: number[]; names: Map<string, string>; gap: boolean }

function text(value: unknown, label: string, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value))
    throw new Fault('Enter ' + label + '.')
  return value.trim()
}

/** Viam's own variable names. Pivot reads them once, when it starts. */
function environmentKey(env: NodeJS.ProcessEnv): { credentials?: ViamCredentials; problem: string } {
  const keyId = env.VIAM_API_KEY_ID?.trim(), key = env.VIAM_API_KEY?.trim()
  if (!keyId && !key) return { problem: '' }
  if (!keyId || !key) return { problem: (keyId ? 'VIAM_API_KEY_ID is set but VIAM_API_KEY isn’t.' : 'VIAM_API_KEY is set but VIAM_API_KEY_ID isn’t.')
    + ' Set both, then restart Pivot.' }
  try {
    return { credentials: { keyId: text(keyId, 'the API key ID', 128), key: text(key, 'the API key', 256) }, problem: '' }
  } catch {
    return { problem: 'VIAM_API_KEY_ID or VIAM_API_KEY isn’t a valid key. Correct them, then restart Pivot.' }
  }
}

export function createViam(options: ViamOptions): Integration {
  const endpoints = options.endpoints ?? { app: 'https://app.viam.com', signaling: 'https://app.viam.com:443' }
  const address = options.address ?? /^[a-z0-9-]+(\.[a-z0-9-]+)+\.viam\.cloud$/
  const spawn = options.spawn ?? spawnWorker
  const times = { ...timing, ...options.timing }
  // Memory only. Saving a key needs per-client access to the service first.
  const environment = environmentKey(options.env ?? process.env)
  let credentials = environment.credentials
  let live: Live | undefined
  let robot: ReturnType<typeof connectRobot> | undefined
  let listing: ChildProcess | undefined
  // Settles when the last listing worker has exited. The next worker waits for it.
  let ending = Promise.resolve(), closed = false
  let logs: RobotLog[] = [], logCursor = 0
  let lastSeen = performance.now(), changes = Promise.resolve()

  function log(entry: Omit<RobotLog, 'seq'>) {
    logs.push({ ...entry, seq: ++logCursor })
    if (logs.length > MAX_LOGS) logs = logs.slice(-MAX_LOGS)
  }
  const note = (message: string, level = 'info') => log({ time: new Date().toISOString(), level, logger: 'pivot', message })

  /** Breaks the plotted line once, so it never joins values across a gap. */
  function gap(current: Live) {
    if (current.gap || !current.names.size) return
    current.gap = true
    options.ingest(current.folder, [...current.names].map(([name, unit]) => ({ name, unit, value: null })))
  }
  const timer = setInterval(() => {
    if (!live) return
    if (performance.now() - live.lastReading > STALE_MS) gap(live)
    if (performance.now() - lastSeen > (options.idleMs ?? 120_000)) void serial(disconnect)
  }, 250)
  timer.unref()

  /** Connecting and disconnecting never overlap. */
  function serial<T>(work: () => Promise<T>): Promise<T> {
    const result = changes.then(work)
    changes = result.then(() => {}, () => {})
    return result
  }
  async function disconnect() {
    const previous = robot
    if (live) { gap(live); note('Disconnected from ' + live.name + '.') }
    robot = undefined
    live = undefined
    await previous?.close()
  }

  function begin(folder: string, name: string, world: 'real' | 'simulated', target: ViamTarget, key: ViamCredentials) {
    const current: Live = {
      folder, name, world, phase: 'connecting', message: 'Connecting…', components: [], ageMs: null, hz: 0,
      logs: 'waiting', lastReading: performance.now(), recent: [], names: new Map(), gap: false,
    }
    let answered = false
    live = current
    logs = []
    note('Connecting to ' + name + ' (' + world + ' robot, read-only).')
    robot = connectRobot({ type: 'connect', credentials: key, endpoints, target }, {
      readings(readings) {
        const now = performance.now()
        if (current.phase !== 'live') note(answered ? 'Reconnected.' : 'Connected.')
        answered = true
        current.phase = 'live'
        current.message = ''
        current.lastReading = now
        current.recent = [...current.recent.filter(time => now - time < 2000), now]
        current.gap = false
        // A joint that stops answering gets a gap of its own.
        const missing = [...current.names].filter(([known]) => !readings.some(item => item.name === known))
        current.names = new Map(readings.map(item => [item.name, item.unit]))
        options.ingest(folder, [...readings, ...missing.map(([known, unit]) => ({ name: known, unit, value: null }))])
      },
      message(message) {
        if (message.type === 'components') { current.components = message.components; return }
        current.logs = message.state
        message.entries.forEach(log)
        if (message.dropped) note(message.dropped + ' robot log lines were skipped because they arrived too fast.', 'warn')
      },
      down(kind) {
        const first = current.phase !== 'lost'
        current.phase = kind === 'key' ? 'refused' : answered || kind === 'offline' ? 'lost' : 'connecting'
        current.message = kind === 'key' ? 'Viam refused this key. Check that it is still valid and covers this robot.'
          : answered ? 'Connection lost. Retrying…'
          : kind === 'offline' ? 'The robot is offline or its address is wrong. Retrying…'
          : 'Could not connect yet. Retrying…'
        if (kind === 'key') { credentials = undefined; gap(current) }
        if (first) note(current.message, 'warn')
      },
    }, spawn, times)
  }

  function summary(): IntegrationSummary {
    return { id: 'viam', name: 'Viam', summary: 'Watch a robot’s joints and logs. Read-only.',
      state: live ? live.phase === 'refused' ? 'failed' : 'active' : credentials ? 'ready' : 'needs-sign-in' }
  }

  async function list(key: ViamCredentials) {
    await ending
    if (closed) throw new Fault('Pivot is closing.', 503)
    if (listing) throw new Fault('Pivot is already looking for robots.', 409)
    const child = spawn()
    listing = child
    return new Promise<{ machines: RobotMachine[]; truncated: boolean }>((resolve, reject) => {
      const stop = setTimeout(() => {
        ending = stopWorker(child, 0)
        reject(new Fault('Viam did not answer. Check your connection and try again.', 504))
      }, options.listMs ?? 30_000)
      child.on('message', raw => {
        const message = raw as FromWorker
        if (message.type === 'machines') resolve({ machines: message.machines, truncated: message.truncated })
        else if (message.type === 'failed') reject(message.kind === 'key'
          ? new Fault('Viam refused this key. Check the key ID and the key.', 422)
          : new Fault('Could not reach Viam. Check your connection and try again.', 502))
        else return
        ending = stopWorker(child, times.stopMs)
      })
      const end = () => {
        clearTimeout(stop)
        listing = undefined
        reject(new Fault('The Viam connection could not start.', 502))
      }
      child.once('exit', end)
      child.once('error', () => { if (!child.pid) end() })
      post(child, { type: 'list', credentials: key, endpoints })
    })
  }

  const keyFrom = (input: Record<string, unknown>): ViamCredentials => {
    if (input.keyId === undefined && input.key === undefined && credentials) return credentials
    return { keyId: text(input.keyId, 'the API key ID', 128), key: text(input.key, 'the API key', 256) }
  }

  return {
    summary,
    status(after): ViamStatus {
      lastSeen = performance.now()
      let connection: RobotConnection | null = null
      if (live) {
        const { lastReading, recent, names, gap: _, ...shown } = live
        const now = performance.now()
        connection = { ...shown, ageMs: names.size ? Math.round(now - lastReading) : null,
          hz: recent.filter(time => now - time < 2000).length / 2 }
      }
      return { ...summary(), signedIn: !!credentials, connection,
        keySource: !credentials ? null : credentials === environment.credentials ? 'environment' : 'pasted',
        keyProblem: credentials ? '' : environment.problem,
        logs: logs.filter(entry => entry.seq > after || after > logCursor), logCursor }
    },
    operations: {
      machines: { effect: 'observe', async run(input) {
        const key = keyFrom(input)
        const found = await list(key)
        credentials = key
        return found
      } },
      connect: { effect: 'observe', async run(input) {
        const key = keyFrom(input)
        const folder = typeof input.folder === 'string' ? input.folder : '.'
        await inside(options.root, folder, 'directory')
        if (input.world !== 'real' && input.world !== 'simulated') throw new Fault('Say whether the robot is real or simulated.')
        const world = input.world
        let target: ViamTarget, name: string
        if (input.address !== undefined) {
          const host = text(input.address, 'the machine address', 253).toLowerCase()
          if (!address.test(host)) throw new Fault('Enter the machine address from Viam’s Connect tab. It ends in .viam.cloud.')
          target = { address: host }
          name = host.split('.')[0]
        } else {
          const id = text(input.machineId, 'a robot', 64)
          if (!/^[\w-]+$/.test(id)) throw new Fault('Choose a robot from the list.')
          target = { machineId: id }
          name = text(input.name, 'a robot name', 200)
        }
        await serial(async () => {
          await disconnect()
          await ending
          if (closed) throw new Fault('Pivot is closing.', 503)
          lastSeen = performance.now()
          credentials = key
          begin(folder, name, world, target, key)
        })
        return {}
      } },
      disconnect: { effect: 'observe', run: () => serial(disconnect) },
      forget: { effect: 'observe', run: () => serial(async () => { await disconnect(); credentials = undefined }) },
    },
    async close() {
      closed = true
      clearInterval(timer)
      credentials = undefined
      if (listing) ending = stopWorker(listing, times.stopMs)
      await serial(disconnect)
      await ending
    },
  }
}
