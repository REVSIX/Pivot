import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import path from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { createWorkbench } from '../server/app.ts'
import { exchange, openWorkbench } from './session.ts'

test('a busy saved port opens an independent desktop service and leaves the original running', async (t) => {
  const root = path.join(import.meta.dirname, '../examples/pendulum')
  const original = await createWorkbench({ root })
  t.after(() => original.close())
  const first = await openWorkbench(original)
  const address = { port: Number(new URL(first.origin).port) }
  const status = async (origin: string, token: string) =>
    (await fetch(origin + '/api/session', { headers: { 'X-Pivot-Token': token } })).status

  const service = spawn(process.execPath, [
    path.join(import.meta.dirname, '../desktop/service.ts'), root, String(address.port),
  ], { windowsHide: true, timeout: 15000 })
  const closed = once(service, 'close')
  t.after(async () => {
    if (service.exitCode === null && service.signalCode === null) service.kill()
    await closed
  })
  const lines = createInterface({ input: service.stdout })
  let errors = ''
  service.stderr.on('data', data => { errors += data })
  service.stdin.write('start\n')
  const ready = await lines[Symbol.asyncIterator]().next()
  const match = /^PIVOT_READY (\d+) ([0-9a-f]{64})$/.exec(ready.value ?? '')
  assert.ok(match, errors || 'Service did not report its assigned port')
  const assigned = Number(match[1])
  assert.notEqual(assigned, address.port)
  const origin = 'http://127.0.0.1:' + assigned
  const token = await exchange(origin, match[2])
  await assert.rejects(exchange(origin, match[2]), /403/)
  assert.equal(await status(origin, token), 200)
  assert.equal(await status(origin, first.token), 403)
  assert.equal(await status(first.origin, token), 403)
  service.stdin.write('stop\n')
  assert.equal((await closed)[0], 0)
  assert.equal(await status(first.origin, first.token), 200)
  assert.ok(!errors.includes(match[2]) && !errors.includes(token), 'credentials must stay out of the error output')
})
