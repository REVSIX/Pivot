import { createHash, randomBytes } from 'node:crypto'
import { Fault } from './workspace.ts'

/** What a credential may do. A new kind of client gets its own scope and its own routes below. */
export type Scope = 'workspace' | 'telemetry'
export interface Grant {
  scope: Scope
  /** The one project a telemetry producer may report on. */
  folder?: string
  /** The embedded run that the user started this producer for. */
  run?: string
  /** Secondary controller processes may publish telemetry, not viewer frames. */
  viewer?: boolean
  revoked: boolean
}
export interface Producer { token: string; grant: Grant; revoke: () => void }
export type Access = ReturnType<typeof createAccess>

const LAUNCH_MS = 10 * 60_000
const MAX_LAUNCHES = 8
const MAX_GRANTS = 128

// Every API route is listed with the scopes that may call it. An unlisted route is refused,
// so adding a handler never exposes it by accident. `:name` matches one path segment.
const WORKSPACE: Scope[] = ['workspace']
const PRODUCER: Scope[] = ['telemetry']
const ROUTES: [method: string, path: string, scopes: Scope[]][] = [
  ['GET', '/session', WORKSPACE],
  ['POST', '/session/launch', WORKSPACE],
  ['GET', '/project', WORKSPACE],
  ['GET', '/tree', WORKSPACE],
  ['GET', '/file', WORKSPACE],
  ['POST', '/file', WORKSPACE],
  ['GET', '/git', WORKSPACE],
  ['POST', '/git', WORKSPACE],
  ['GET', '/diff', WORKSPACE],
  ['POST', '/clone', WORKSPACE],
  ['GET', '/tasks', WORKSPACE],
  ['GET', '/platformio', WORKSPACE],
  ['GET', '/themes/monkeytype', WORKSPACE],
  ['POST', '/run', WORKSPACE],
  ['GET', '/telemetry', ['workspace', 'telemetry']],
  ['POST', '/telemetry', PRODUCER],
  ['POST', '/telemetry/clear', WORKSPACE],
  ['GET', '/telemetry/export/:format', WORKSPACE],
  ['POST', '/sim/external', PRODUCER],
  ['POST', '/sim/external/frame', PRODUCER],
  ['POST', '/sim/external/heartbeat', PRODUCER],
  ['POST', '/sim/external/close', PRODUCER],
  ['POST', '/sim/preview', WORKSPACE],
  ['POST', '/sim/open', WORKSPACE],
  ['GET', '/sim/active', WORKSPACE],
  ['GET', '/sim/:id', WORKSPACE],
  ['POST', '/sim/:id/action', WORKSPACE],
  ['GET', '/integrations', WORKSPACE],
  ['GET', '/integrations/:id', WORKSPACE],
  ['POST', '/integrations/:id/run', WORKSPACE],
]
const policy = ROUTES.map(([method, route, scopes]) => ({
  method,
  scopes,
  match: new RegExp('^' + route.replace(/:\w+/g, '[^/]+') + '$'),
}))
/** Scopes for one exact method and path. The first match wins, like the router. */
export function routeScopes(method: string, path: string): Scope[] | undefined {
  return policy.find((route) => route.method === method && route.match.test(path))?.scopes
}

const digest = (secret: string) => createHash('sha256').update(secret).digest('hex')
const secret = () => randomBytes(32).toString('hex')

/** Credentials for one service. They live in memory only, as digests, and end with the service. */
export function createAccess(options: { launchMs?: number } = {}) {
  const launches = new Map<string, number>()
  const grants = new Map<string, Grant>()
  let closed = false
  function issue(grant: Grant) {
    if (closed) throw new Fault('Pivot is closing.', 503)
    if (grants.size >= MAX_GRANTS) throw new Fault('Too many open sessions. Close a terminal or restart Pivot.', 503)
    const token = secret()
    grants.set(digest(token), grant)
    return token
  }
  return {
    /** A secret that opens one window, once. Only the launcher or an open window can ask for it. */
    launch() {
      if (closed) throw new Fault('Pivot is closing.', 503)
      const value = secret()
      launches.set(digest(value), performance.now() + (options.launchMs ?? LAUNCH_MS))
      if (launches.size > MAX_LAUNCHES) launches.delete(launches.keys().next().value!)
      return value
    },
    exchange(value: unknown) {
      const key = typeof value === 'string' && /^[0-9a-f]{64}$/.test(value) ? digest(value) : ''
      const expires = launches.get(key)
      launches.delete(key)
      if (expires === undefined || performance.now() >= expires)
        throw new Fault('This Pivot link was already used or has expired.', 403)
      return issue({ scope: 'workspace', revoked: false })
    },
    /** Access for one program that Pivot starts. The caller revokes it when the program ends. */
    producer(folder: string, run?: string, viewer = true): Producer {
      const grant: Grant = { scope: 'telemetry', folder, run, viewer, revoked: false }
      const token = issue(grant)
      return {
        token,
        grant,
        revoke() {
          grant.revoked = true
          grants.delete(digest(token))
        },
      }
    },
    find(token: unknown) {
      return typeof token === 'string' ? grants.get(digest(token)) : undefined
    },
    close() {
      closed = true
      launches.clear()
      for (const grant of grants.values()) grant.revoked = true
      grants.clear()
    },
  }
}
