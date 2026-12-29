import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { createSupervisor } from '../scripts/viam-trial/supervisor.mjs'

const fixture = fileURLToPath(new URL('./fixtures/viam-trial-worker.mjs', import.meta.url))
function setup(modes, options = {}) {
  const events = [], children = []
  const supervisor = createSupervisor({
    input: {}, emit: event => events.push(event), retryMs: 20,
    startupMs: 15000, readMs: 500, stopMs: 1000,
    spawn: () => {
      const child = fork(fixture, [modes[Math.min(children.length, modes.length - 1)]],
        { execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
      children.push(child)
      return child
    }, ...options,
  })
  return { supervisor, events, children }
}
async function fresh(supervisor) {
  const until = Date.now() + 20000
  while (Date.now() < until) {
    try { return await supervisor.read() } catch { await sleep(30) }
  }
  throw new Error('fake worker did not recover')
}

test('hung SDK read kills only worker and reconnects with six joints', { timeout: 45000 }, async t => {
  const { supervisor, events, children } = setup(['hang-read', 'normal'])
  t.after(() => supervisor.close())
  assert.deepEqual((await fresh(supervisor)).values, [0,1,2,3,4,5])
  const pending = supervisor.read()
  await assert.rejects(supervisor.read(), /read already pending/)
  await assert.rejects(pending, /read timeout/)
  assert.deepEqual((await fresh(supervisor)).values, [0,1,2,3,4,5])
  assert.equal(children.length, 2)
  assert.notEqual(children[0].exitCode === null && children[0].signalCode === null, true)
  assert.ok(events.some(e => e.event === 'worker-retired' && e.reason === 'read-timeout'))
  assert.equal(supervisor.metrics().workerStarts, 2)
})

test('startup failure is retried and close reaps the child', { timeout: 45000 }, async t => {
  const { supervisor, children } = setup(['exit-start', 'normal'])
  t.after(() => supervisor.close())
  assert.equal((await fresh(supervisor)).values.length, 6)
  assert.equal(children.length, 2)
  await supervisor.close()
  assert.ok(children.every(c => c.exitCode !== null || c.signalCode !== null))
  await assert.rejects(supervisor.read(), /closed/)
})

test('invalid sample cannot be published as fresh', { timeout: 45000 }, async t => {
  const { supervisor, events } = setup(['bad-sample', 'normal'])
  t.after(() => supervisor.close())
  assert.equal((await fresh(supervisor)).values.length, 6)
  assert.ok(events.some(e => e.event === 'worker-retired' && e.reason === 'invalid-sample'))
})
