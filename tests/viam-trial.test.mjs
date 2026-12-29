import test from 'node:test'
import assert from 'node:assert/strict'
import { pollJoints } from '../scripts/viam-trial/poll.mjs'

function fixture(read, durationMs = 3000) {
  let time = 0
  const events = []
  const run = () => pollJoints({ read, durationMs, emit: event => events.push(event),
    now: () => time, pause: async ms => { time += ms }, utc: () => 'test-time',
    memory: () => ({ rss: 100 }) })
  return { run, events }
}

for (const count of [5, 6]) {
  test('polls a ' + count + '-joint arm at 2 Hz without fixed joint count', async () => {
    const values = Array.from({ length: count }, (_, i) => i)
    const { run, events } = fixture(async () => ({ values }))
    const result = await run()
    assert.equal(result.samples, 6)
    assert.equal(result.jointCount, count)
    assert.deepEqual(events.map(e => e.joints), Array(6).fill(values))
    assert.ok(events.every(e => e.ageMs === 0 && e.robot.startsWith('simulated')))
  })
}

test('failed and invalid readings become stale and then recover without exposing errors', async () => {
  let index = 0
  const { run, events } = fixture(async () => {
    index++
    if (index === 1 || index === 6) return { values: [1, 2] }
    if (index === 2) return { values: [NaN] }
    throw new Error('private request context')
  })
  const result = await run()
  assert.equal(result.failures, 4)
  assert.equal(result.recoveries, 1)
  assert.equal(result.maxGapMs, 2500)
  assert.ok(events.some(e => e.state === 'stale' && e.ageMs === 2000))
  assert.equal(events.filter(e => e.joints).length, 2)
  assert.ok(!JSON.stringify(events).includes('private request context'))
})

test('a read never overlaps another read', async () => {
  let active = false
  const { run } = fixture(async () => {
    assert.equal(active, false)
    active = true
    await Promise.resolve()
    active = false
    return { values: [0] }
  })
  assert.equal((await run()).samples, 6)
})

test('initial failure is stale with unknown age and no invented joints', async () => {
  const { run, events } = fixture(async () => { throw new Error('not connected') }, 500)
  assert.equal((await run()).samples, 0)
  assert.deepEqual(events[0], { event: 'sample', at: 'test-time',
    robot: 'simulated (operator confirmed)', ageMs: null, state: 'stale' })
})

test('RPC failure and missing joint positions reach the diagnostic callback', async () => {
  const diagnostics = [], events = []
  let now = 0, count = 0
  const result = await pollJoints({
    read: async () => { if (++count === 1) throw new Error('RPC failure'); return undefined },
    durationMs: 1000, emit: value => events.push(value), onReadError: error => diagnostics.push(error.message),
    now: () => now, pause: async ms => { now += ms },
    memory: () => ({ rss: 100 }),
  })
  assert.deepEqual(diagnostics, ['RPC failure', 'invalid sample'])
  assert.equal(result.failures, 2)
  assert.ok(events.every(event => event.state === 'stale'))
})
