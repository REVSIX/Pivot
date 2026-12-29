// Runs Viam's SDK in its own process. A Viam call can ignore its timeout when the network
// drops, so the service must be able to end this process without ending itself.
// This file only reads. It must never call a method that can move a robot.
import type { RobotComponent, RobotLog, RobotMachine } from '../../shared/integrations.ts'
import type { FromWorker, Reading, ToWorker, ViamCredentials, ViamTarget } from './viam-messages.ts'
import { failureKind, jointNames, type JointName } from './viam-parse.ts'

const MAX_MACHINES = 500
const MAX_COMPONENTS = 16
const REDISCOVER_MS = 10_000
const RPC_MS = 1250

// The SDK logs request details. Nothing from it may reach a log or a terminal.
for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) console[method] = () => {}

type CallOptions = { headers: Record<string, string>; timeoutMs: number; signal: AbortSignal }
type Key = { type: 'api-key'; authEntity: string; payload: string }
type LogEntry = { level: string; time?: { toDate(): Date }; loggerName: string; message: string }

// The part of the SDK that Pivot uses. Its published types don't resolve under NodeNext and
// leave out call options. Listing only reads here also keeps movement calls from compiling.
interface AppClient {
  listOrganizations(): Promise<{ id: string }[]>
  listLocations(organization: string): Promise<{ id: string; name: string }[]>
  listRobots(location: string): Promise<{ id: string; name: string; onlineState: number; secondsSinceOnline: bigint }[]>
  getRobotParts(machine: string): Promise<{ id: string; fqdn: string; mainPart: boolean }[]>
  tailRobotPartLogs(part: string, queue: LogEntry[], filter?: string, errorsOnly?: boolean): Promise<void>
}
interface RobotClient {
  resourceNames(): Promise<{ type: string; subtype: string; name: string }[]>
  getCloudMetadata(): Promise<{ robotPartId: string }>
  disconnect(): Promise<void>
}
interface ArmClient {
  getJointPositions(extra: object, options: CallOptions): Promise<{ values: number[] }>
  getKinematics(extra: object, options: CallOptions): Promise<unknown>
}
interface GripperClient { getPercentOpen(extra: object, options: CallOptions): Promise<number> }
interface SDK {
  createViamClient(settings: { serviceHost: string; credentials: Key }): Promise<{ appClient: AppClient }>
  createRobotClient(settings: {
    host: string; credentials: Key; signalingAddress: string; disableSessions: true
    dialTimeoutMs: number; reconnectMaxAttempts: number; reconnectMaxWait: number
  }): Promise<RobotClient>
  ArmClient: new (robot: RobotClient, name: string) => ArmClient
  GripperClient: new (robot: RobotClient, name: string) => GripperClient
}

const send = (message: FromWorker) => { if (process.connected) process.send!(message) }
const options = (): CallOptions => ({ headers: {}, timeoutMs: RPC_MS, signal: AbortSignal.timeout(RPC_MS + 250) })

async function loadSdk(): Promise<SDK> {
  const webrtc: Record<string, unknown> = await import('node-datachannel/polyfill')
  const { createGrpcTransport } = await import('@connectrpc/connect-node')
  const scope = globalThis as Record<string, unknown>
  scope.VIAM = { GRPC_TRANSPORT_FACTORY: (settings: { baseUrl: string }) => createGrpcTransport({ httpVersion: '2', ...settings }) }
  for (const name of Object.keys(webrtc)) if (name !== 'default') scope[name] = webrtc[name]
  return await import('@viamrobotics/sdk') as unknown as SDK
}

const apiKey = (credentials: ViamCredentials): Key =>
  ({ type: 'api-key', authEntity: credentials.keyId, payload: credentials.key })

async function listMachines(app: AppClient) {
  const machines = new Map<string, RobotMachine>()
  let truncated = false
  for (const organization of await app.listOrganizations()) {
    const locations = await app.listLocations(organization.id)
    // A few at a time, because one organization can have many locations.
    for (let start = 0; start < locations.length; start += 6) {
      await Promise.all(locations.slice(start, start + 6).map(async location => {
        for (const robot of await app.listRobots(location.id)) {
          if (machines.size >= MAX_MACHINES) { truncated = true; return }
          const online = robot.onlineState === 1 ? true : robot.onlineState === 2 ? false : null
          machines.set(robot.id, {
            id: robot.id, name: robot.name, location: location.name, online,
            ...(online === false && robot.secondsSinceOnline > 0n ? { offlineSeconds: Number(robot.secondsSinceOnline) } : {}),
          })
        }
      }))
    }
  }
  send({ type: 'machines', machines: [...machines.values()], truncated })
}

let sdk: SDK
let machine: RobotClient
let resources = ''
let discovered = 0
let arms: { name: string; client: ArmClient; joints: JointName[] }[] = []
let grippers: { name: string; client: GripperClient; opening: boolean }[] = []

async function discover() {
  const names = (await machine.resourceNames())
    .filter(item => item.type === 'component' && (item.subtype === 'arm' || item.subtype === 'gripper'))
    .sort((a, b) => a.name.localeCompare(b.name)).slice(0, MAX_COMPONENTS)
  discovered = performance.now()
  const current = names.map(item => item.subtype + ':' + item.name).join('\n')
  if (current === resources && resources) return
  resources = current
  arms = await Promise.all(names.filter(item => item.subtype === 'arm').map(async ({ name }) => {
    const client = new sdk.ArmClient(machine, name)
    // Names are a convenience. An arm without a kinematic model still has joint values.
    const model = await client.getKinematics({}, options()).catch(() => undefined)
    return { name, client, joints: jointNames(model) }
  }))
  grippers = names.filter(item => item.subtype === 'gripper')
    .map(({ name }) => ({ name, client: new sdk.GripperClient(machine, name), opening: true }))
  announced = ''
}

let announced = ''
function announce(readings: Reading[]) {
  const component = (name: string, type: 'arm' | 'gripper'): RobotComponent =>
    ({ name, type, signals: readings.filter(item => item.name.startsWith(name + '/')).map(item => item.name) })
  const components = [...arms.map(arm => component(arm.name, 'arm')), ...grippers.map(item => component(item.name, 'gripper'))]
  const current = JSON.stringify(components)
  if (current !== announced) send({ type: 'components', components })
  announced = current
}

async function read(): Promise<Reading[]> {
  if (performance.now() - discovered > REDISCOVER_MS || (!arms.length && !grippers.length)) await discover()
  let answered = 0
  const results = await Promise.all([
    ...arms.map(async arm => {
      const { values } = await arm.client.getJointPositions({}, options())
      if (!values.length || !values.every(Number.isFinite)) throw new Error('invalid joint positions')
      answered++
      const names = arm.joints.length === values.length ? arm.joints
        : values.map((_, index) => ({ name: 'joint_' + (index + 1), unit: 'deg' }))
      return values.map((value, index) => ({ name: arm.name + '/' + names[index].name + '/position', value, unit: names[index].unit }))
    }),
    ...grippers.filter(item => item.opening).map(async item => {
      try {
        const value = await item.client.getPercentOpen({}, options())
        answered++
        return Number.isFinite(value) ? [{ name: item.name + '/opening', value, unit: '%' }] : []
      } catch (error) {
        // Many grippers don't report their opening. Ask once.
        if ((error as { code?: number }).code !== 12) throw error
        item.opening = false
        return []
      }
    }),
  ].map(request => request.catch(() => [] as Reading[])))
  if (!answered && (arms.length || grippers.some(item => item.opening))) throw new Error('no component answered')
  const readings = results.flat()
  announce(readings)
  return readings
}

async function streamLogs(credentials: ViamCredentials, app: string, partId: string | undefined) {
  const unavailable = () => send({ type: 'logs', state: 'unavailable', entries: [], dropped: 0 })
  try { partId ??= (await machine.getCloudMetadata()).robotPartId } catch { /* reported below */ }
  if (!partId) { unavailable(); return }
  let batch: Omit<RobotLog, 'seq'>[] = [], dropped = 0
  const seen = new Set<string>()
  setInterval(() => {
    if (!batch.length && !dropped) return
    send({ type: 'logs', state: 'streaming', entries: batch, dropped })
    batch = []; dropped = 0
  }, 250)
  const receive = (entry: LogEntry) => {
    const time = (entry.time?.toDate() ?? new Date()).toISOString()
    // Reconnecting repeats recent lines.
    const id = time + entry.loggerName + entry.message
    if (seen.has(id)) return
    seen.add(id)
    if (seen.size > 1000) seen.delete(seen.values().next().value!)
    if (batch.length >= 200) { dropped++; return }
    batch.push({ time, level: entry.level.slice(0, 16), logger: entry.loggerName.slice(0, 120),
      message: entry.message.replaceAll(credentials.key, '[key]').slice(0, 2000) })
  }
  for (let wait = 1000; ; wait = Math.min(wait * 2, 30_000)) {
    try {
      const { appClient } = await sdk.createViamClient({ serviceHost: app, credentials: apiKey(credentials) })
      // The SDK appends to an array. Take each line instead, so nothing accumulates.
      const queue: LogEntry[] = []
      queue.push = (...entries) => { entries.forEach(receive); return 0 }
      send({ type: 'logs', state: 'streaming', entries: [], dropped: 0 })
      await appClient.tailRobotPartLogs(partId, queue, undefined, false)
    } catch (error) {
      if (failureKind(error) === 'key') { unavailable(); return }
    }
    await new Promise(resolve => setTimeout(resolve, wait))
  }
}

async function connect(credentials: ViamCredentials, endpoints: { app: string; signaling: string }, target: ViamTarget) {
  let host: string, partId: string | undefined
  if ('address' in target) host = target.address
  else {
    const { appClient } = await sdk.createViamClient({ serviceHost: endpoints.app, credentials: apiKey(credentials) })
    const part = (await appClient.getRobotParts(target.machineId)).find(item => item.mainPart)
    if (!part?.fqdn) throw new Error('host appears to be offline')
    host = part.fqdn
    partId = part.id
  }
  machine = await sdk.createRobotClient({
    host, credentials: apiKey(credentials), signalingAddress: endpoints.signaling,
    // A session belongs to a client that moves the robot. Viewing must not hold one.
    disableSessions: true, dialTimeoutMs: 5000, reconnectMaxAttempts: 1, reconnectMaxWait: 500,
  })
  await discover()
  send({ type: 'ready' })
  void streamLogs(credentials, endpoints.app, partId)
}

let reading = false
async function receive(message: ToWorker) {
  if (message.type === 'shutdown') {
    // The service ends this process if a clean goodbye takes too long.
    try { await machine?.disconnect() } finally { process.exit(0) }
  } else if (message.type === 'read') {
    if (reading) return
    reading = true
    try { send({ type: 'sample', id: message.id, readings: await read() }) }
    catch { send({ type: 'read-failed', id: message.id }) }
    finally { reading = false }
  } else {
    try {
      sdk = await loadSdk()
      if (message.type === 'connect') await connect(message.credentials, message.endpoints, message.target)
      else {
        const client = await sdk.createViamClient({ serviceHost: message.endpoints.app, credentials: apiKey(message.credentials) })
        await listMachines(client.appClient)
      }
    } catch (error) { send({ type: 'failed', kind: failureKind(error) }) }
  }
}

if (process.argv[2] === '--probe') {
  // Checks that the native WebRTC package loads. Contacts nothing.
  await loadSdk()
  const peer = new RTCPeerConnection({ iceServers: [] })
  peer.createDataChannel('pivot')
  const offer = await peer.createOffer()
  peer.close()
  process.exit(offer.sdp ? 0 : 1)
}
process.on('uncaughtException', () => process.exit(2))
process.on('unhandledRejection', () => process.exit(2))
process.on('disconnect', () => process.exit(0))
process.on('message', message => void receive(message as ToWorker))
