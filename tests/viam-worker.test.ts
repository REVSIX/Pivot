import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http2'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { connectNodeAdapter } from '@connectrpc/connect-node'
import { Code, ConnectError } from '@connectrpc/connect'
import { MethodKind, proto3 } from '@bufbuild/protobuf'

const worker = fileURLToPath(new URL('../server/integrations/viam-worker.ts', import.meta.url))

test('the native WebRTC package loads in the worker', async () => {
  const child = fork(worker, ['--probe'], { execArgv: [], stdio: 'ignore' })
  assert.deepEqual(await once(child, 'exit'), [0, null])
})

// The real SDK in the real worker, against a local copy of the few Viam cloud calls that Pivot makes.
test('the worker lists robots across locations and reports a refused key', async t => {
  const { appApi } = await import('@viamrobotics/sdk') as unknown as { appApi: Record<string, never> }
  const field = (no: number, name: string) => ({ no, name, kind: 'scalar' as const, T: 9 })
  const Credentials = proto3.makeMessageType('proto.rpc.v1.Credentials', () => [field(1, 'type'), field(2, 'payload')])
  const AuthenticateRequest = proto3.makeMessageType('proto.rpc.v1.AuthenticateRequest',
    () => [field(1, 'entity'), { no: 2, name: 'credentials', kind: 'message', T: Credentials }])
  const AuthenticateResponse = proto3.makeMessageType('proto.rpc.v1.AuthenticateResponse', () => [field(1, 'access_token')])
  const calls: string[] = []
  const unary = (name: string, answer: (request: any) => object) => ({
    definition: { name, I: appApi[name + 'Request'], O: appApi[name + 'Response'], kind: MethodKind.Unary },
    run(request: object, context: { requestHeader: Headers }) {
      calls.push(name)
      if (context.requestHeader.get('authorization') !== 'Bearer token') throw new ConnectError('no token', Code.Unauthenticated)
      return answer(request)
    },
  })
  const methods = {
    listOrganizations: unary('ListOrganizations', () => ({ organizations: [{ id: 'org' }] })),
    listLocations: unary('ListLocations', () => ({ locations: Array.from({ length: 9 }, (_, index) => ({ id: 'l' + index, name: 'Lab ' + index })) })),
    listRobots: unary('ListRobots', ({ locationId }) => ({ robots: [
      { id: locationId + '-a', name: 'arm', onlineState: 1 }, { id: locationId + '-b', name: 'old arm', onlineState: 2, secondsSinceOnline: 7200n },
    ] })),
  }
  const pick = <T>(choose: (method: typeof methods.listRobots) => T) =>
    Object.fromEntries(Object.entries(methods).map(([name, method]) => [name, choose(method)]))
  const cloud = createServer(connectNodeAdapter({ routes(router) {
    router.service({ typeName: 'proto.rpc.v1.AuthService', methods: {
      authenticate: { name: 'Authenticate', I: AuthenticateRequest, O: AuthenticateResponse, kind: MethodKind.Unary },
    } } as never, { authenticate(request: any) {
      if (request.entity !== 'id' || request.credentials.payload !== 'good') throw new ConnectError('invalid credentials', Code.Unauthenticated)
      return { accessToken: 'token' }
    } } as never)
    router.service({ typeName: 'viam.app.v1.AppService', methods: pick(method => method.definition) } as never, pick(method => method.run) as never)
  } }))
  cloud.listen(0, '127.0.0.1')
  await once(cloud, 'listening')
  const app = 'http://127.0.0.1:' + (cloud.address() as AddressInfo).port
  const list = async (key: string) => {
    const child = fork(worker, [], { execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
    try {
      child.send({ type: 'list', credentials: { keyId: 'id', key }, endpoints: { app, signaling: app } })
      const [message] = await once(child, 'message', { signal: AbortSignal.timeout(20_000) })
      return message
    } finally {
      child.kill()
      await once(child, 'exit')
    }
  }
  t.after(() => { cloud.close() })
  const { type, machines, truncated } = await list('good')
  assert.equal(type, 'machines')
  assert.equal(truncated, false)
  assert.equal(machines.length, 18)
  assert.deepEqual(machines.find((item: { id: string }) => item.id === 'l8-a'), { id: 'l8-a', name: 'arm', location: 'Lab 8', online: true })
  assert.deepEqual(machines.find((item: { id: string }) => item.id === 'l8-b'), { id: 'l8-b', name: 'old arm', location: 'Lab 8', online: false, offlineSeconds: 7200 })
  assert.ok(calls.every(name => name.startsWith('List')))
  assert.deepEqual(await list('bad'), { type: 'failed', kind: 'key' })
})
