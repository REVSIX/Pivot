import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { fork, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createWorkbench } from '../server/app.ts'
import { createIntegrations, type Integration } from '../server/integrations/index.ts'
import { failureKind, jointNames } from '../server/integrations/viam-parse.ts'
import type { ViamOptions } from '../server/integrations/viam.ts'
import { openWorkbench } from './session.ts'

const fixture = fileURLToPath(new URL('./fixtures/viam-worker.mjs', import.meta.url))
const address = 'arm-main.abc123.viam.cloud'

async function start(t: TestContext, viam: Partial<ViamOptions> = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'pivot-viam-'))
  const workers: ChildProcess[] = []
  const workbench = await createWorkbench({ root, viam: {
    spawn() {
      assert.ok(workers.every(worker => worker.exitCode !== null || worker.signalCode !== null), 'only one worker may run')
      const worker = fork(fixture, [], { execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
      workers.push(worker)
      return worker
    },
    timing: { periodMs: 10, readMs: 150, retryMs: 20, maxRetryMs: 50, stopMs: 500 }, env: {}, ...viam,
  } })
  const { origin, token } = await openWorkbench(workbench)
  let closed = false
  const close = async () => { if (!closed) { closed = true; await workbench.close() } }
  t.after(async () => { await close(); await rm(root, { recursive: true, force: true }) })
  const url = origin + '/api/'
  const headers = { 'X-Pivot-Token': token, 'Content-Type': 'application/json' }
  const text = async (route: string) => (await fetch(url + route, { headers })).text()
  const run = async (operation: string, input?: unknown) => {
    const response = await fetch(url + 'integrations/viam/run', { method: 'POST', headers, body: JSON.stringify({ operation, input }) })
    return { status: response.status, body: await response.json() }
  }
  const status = async (after = 0) => JSON.parse(await text('integrations/viam?after=' + after))
  const until = async (ready: (state: any) => boolean) => {
    for (let attempt = 0; attempt < 400; attempt++) {
      const state = await status()
      if (ready(state)) return state
      await wait(20)
    }
    throw new Error('Timed out: ' + JSON.stringify(await status()))
  }
  const connect = (key: string) => run('connect', { address, keyId: 'id', key, world: 'simulated', folder: '.' })
  return { run, text, status, until, connect, workers, close, url, headers, access: workbench.access }
}

test('a robot connection plots joints, keeps the key private, and ends with the service', async t => {
  const pivot = await start(t)
  assert.equal((await pivot.connect('secret-marker')).status, 200)
  const state = await pivot.until(value => value.connection?.phase === 'live' && value.connection.logs === 'streaming')
  assert.equal(state.connection.world, 'simulated')
  assert.equal(state.connection.name, 'arm-main')
  assert.deepEqual(state.connection.components[0].signals, ['arm/waist/position'])
  const telemetry = JSON.parse(await pivot.text('telemetry'))
  assert.equal(telemetry.channels[0].name, 'Viam/arm/waist/position')
  assert.equal(telemetry.channels[0].unit, 'deg')
  assert.equal(telemetry.channels[0].source, 'viam')
  for (const route of ['integrations', 'integrations/viam', 'telemetry', 'telemetry/export/csv'])
    assert.doesNotMatch(await pivot.text(route), /secret-marker/)
  for (const worker of pivot.workers) assert.doesNotMatch(worker.spawnargs.join(' '), /secret-marker/)
  await pivot.close()
  assert.ok(pivot.workers.every(worker => worker.exitCode !== null || worker.signalCode !== null))
})

test('a worker that hangs is replaced, and the plot shows a gap', async t => {
  const pivot = await start(t)
  await pivot.connect('hang-after-3')
  await pivot.until(value => value.connection?.phase === 'lost')
  await pivot.until(value => value.connection?.phase === 'live' && pivot.workers.length > 1)
  assert.equal(pivot.workers[0].signalCode, 'SIGKILL')
  const messages = (await pivot.status()).logs.map((entry: { message: string }) => entry.message)
  assert.ok(messages.includes('Connection lost. Retrying…'))
  assert.ok(messages.includes('Reconnected.'))
})

test('two seconds without data writes one gap', async t => {
  const pivot = await start(t, { timing: { periodMs: 10, readMs: 60_000, stopMs: 500 } })
  await pivot.connect('hang-after-3')
  await wait(2600)
  const { samples } = JSON.parse(await pivot.text('telemetry'))
  assert.deepEqual(samples.map((point: { value: number | null }) => point.value), [1, 2, 3, null])
  assert.ok((await pivot.status()).connection.ageMs > 2000)
})

test('a refused key stops the retries and is forgotten', async t => {
  const pivot = await start(t)
  await pivot.connect('refused')
  const state = await pivot.until(value => value.connection?.phase === 'refused')
  assert.equal(state.signedIn, false)
  await wait(200)
  assert.equal(pivot.workers.length, 1)
  const listed = await pivot.run('machines', { keyId: 'id', key: 'refused' })
  assert.equal(listed.status, 422)
  assert.match(listed.body.error, /refused this key/)
})

test('an offline robot is retried until the user disconnects', async t => {
  const pivot = await start(t)
  await pivot.connect('offline')
  await pivot.until(() => pivot.workers.length >= 3)
  assert.match((await pivot.status()).connection.message, /offline/)
  await pivot.run('disconnect')
  const count = pivot.workers.length
  await wait(200)
  assert.equal(pivot.workers.length, count)
  assert.equal((await pivot.status()).connection, null)
})

test('the robot list reuses the key in memory, and a slow answer times out', async t => {
  const pivot = await start(t, { listMs: 1500 })
  assert.equal((await pivot.run('machines')).status, 400)
  const listed = await pivot.run('machines', { keyId: 'id', key: 'slow-exit' })
  assert.equal(listed.body.machines[0].name, 'bench')
  // The next worker waits for the last one, even when it is slow to exit.
  assert.equal((await pivot.run('machines')).status, 200)
  assert.equal((await pivot.run('connect', { machineId: 'm1', name: 'bench', world: 'real', folder: '.' })).status, 200)
  await pivot.run('forget')
  assert.equal((await pivot.status()).signedIn, false)
  const slow = await pivot.run('machines', { keyId: 'id', key: 'hang' })
  assert.equal(slow.status, 504)
})

test('the key can come from environment variables', async t => {
  const pivot = await start(t, { env: { VIAM_API_KEY_ID: ' env-id ', VIAM_API_KEY: 'env-secret-marker' } })
  assert.equal((await pivot.status()).keySource, 'environment')
  assert.equal((await pivot.run('machines')).status, 200)
  assert.equal((await pivot.run('connect', { address, world: 'simulated', folder: '.' })).status, 200)
  await pivot.until(value => value.connection?.phase === 'live')
  assert.doesNotMatch(await pivot.text('integrations/viam'), /env-secret-marker|env-id/)
  await pivot.run('disconnect')
  await pivot.run('machines', { keyId: 'id', key: 'good' })
  assert.equal((await pivot.status()).keySource, 'pasted')
  await pivot.run('forget')
  assert.equal((await pivot.status()).signedIn, false)
  const half = await start(t, { env: { VIAM_API_KEY: 'half-marker' } })
  const state = await half.status()
  assert.equal(state.signedIn, false)
  assert.match(state.keyProblem, /VIAM_API_KEY_ID isn’t/)
  assert.doesNotMatch(JSON.stringify(state), /half-marker/)
})

test('requests are refused before the key goes anywhere', async t => {
  const pivot = await start(t)
  const input = { address, keyId: 'id', key: 'good', world: 'real', folder: '.' }
  for (const [change, expected] of [
    [{ address: 'evil.example' }, 400], [{ address: 'evil.example/.viam.cloud' }, 400], [{ address: 'viam.cloud.evil.example' }, 400],
    [{ world: undefined }, 400], [{ folder: '../outside' }, 400], [{ key: '' }, 400], [{ key: 'a\nb' }, 400],
    [{ address: undefined, machineId: '../x', name: 'x' }, 400],
  ] as const) assert.equal((await pivot.run('connect', { ...input, ...change })).status, expected, JSON.stringify(change))
  assert.equal((await pivot.run('moveToJointPositions')).status, 404)
  assert.equal((await pivot.run('constructor')).status, 404)
  assert.equal((await fetch(pivot.url + 'integrations/viam')).status, 403)
  // A program that Pivot starts can report telemetry, but it can't see or use a robot.
  const program = { 'X-Pivot-Token': pivot.access.producer('.').token, 'Content-Type': 'application/json' }
  assert.equal((await fetch(pivot.url + 'integrations', { headers: program })).status, 403)
  assert.equal((await fetch(pivot.url + 'integrations/viam', { headers: program })).status, 403)
  assert.equal((await fetch(pivot.url + 'integrations/viam/run', { method: 'POST', headers: program, body: '{"operation":"disconnect"}' })).status, 403)
  assert.equal(pivot.workers.length, 0)
})

test('robot logs are bounded', async t => {
  const pivot = await start(t)
  await pivot.connect('chatty')
  const state = await pivot.until(value => value.connection?.logs === 'streaming')
  assert.ok(state.logs.length <= 500)
  assert.equal((await pivot.status(state.logCursor)).logs.filter((entry: { logger: string }) => entry.logger === 'arm').length, 0)
})

test('a connection that no window watches ends', async t => {
  const pivot = await start(t, { idleMs: 300 })
  await pivot.connect('good')
  await pivot.until(value => value.connection?.phase === 'live')
  await wait(1200)
  assert.equal((await pivot.status()).connection, null)
})

test('one integration that fails to stop does not affect another', async () => {
  let stopped = false
  const make = (id: string, close: () => Promise<void>): Integration => {
    const summary = () => ({ id, name: id, summary: '', state: 'ready' as const })
    return { summary, status: summary, operations: {}, close }
  }
  const integrations = createIntegrations([
    make('broken', async () => { throw new Error('stuck') }),
    make('fine', async () => { stopped = true }),
  ])
  await integrations.close()
  assert.equal(stopped, true)
  assert.throws(() => createIntegrations([make('same', async () => {}), make('same', async () => {})]), /unique/)
})

test('joint names follow the chain from the base', () => {
  const model = {
    links: [{ id: 'base', parent: 'world' }, { id: 'forearm', parent: 'elbow' }, { id: 'upper', parent: 'shoulder' }],
    joints: [{ id: 'elbow', type: 'revolute', parent: 'upper' }, { id: 'shoulder', type: 'revolute', parent: 'base' }, { id: 'rail', type: 'prismatic', parent: 'forearm' }],
  }
  assert.deepEqual(jointNames(model), [{ name: 'shoulder', unit: 'deg' }, { name: 'elbow', unit: 'deg' }, { name: 'rail', unit: 'mm' }])
  // Two joints on one link is a tree, and its order isn't certain.
  assert.deepEqual(jointNames({ ...model, joints: [...model.joints, { id: 'finger', type: 'revolute', parent: 'upper' }] }), [])
  assert.deepEqual(jointNames({ links: [{ id: 'a', parent: 'b' }], joints: [{ id: 'b', type: 'revolute', parent: 'a' }] }), [])
  assert.deepEqual(jointNames(undefined), [])
})

test('SDK errors become a reason the user can act on', () => {
  assert.equal(failureKind({ code: 16 }), 'key')
  assert.equal(failureKind(new Error('dial', { cause: [new Error('x'), { code: 7 }] })), 'key')
  assert.equal(failureKind(new Error('host appears to be offline')), 'offline')
  assert.equal(failureKind('text'), 'other')
  const loop: { cause?: unknown } = {}
  loop.cause = loop
  assert.equal(failureKind(loop), 'other')
})
