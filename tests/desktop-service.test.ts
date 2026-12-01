import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import path from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { createWorkbench } from '../server/app.ts'

test('a busy saved port opens an independent desktop service and leaves the original running', async (t) => {
  const root = path.join(import.meta.dirname, '../examples/pendulum')
  const original = await createWorkbench({ root })
  t.after(() => original.close())
  original.server.listen(0, '127.0.0.1')
  await once(original.server, 'listening')
  const address = original.server.address()
  assert.ok(address && typeof address === 'object')
  const session = async (port: number) =>
    (await (await fetch(`http://127.0.0.1:${port}/api/session`)).json()).token
  const firstToken = await session(address.port)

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
  const match = /^PIVOT_READY (\d+)$/.exec(ready.value ?? '')
  assert.ok(match, errors || 'Service did not report its assigned port')
  const assigned = Number(match[1])
  assert.notEqual(assigned, address.port)
  const secondToken = await session(assigned)
  assert.ok(secondToken)
  assert.notEqual(secondToken, firstToken)
  service.stdin.write('stop\n')
  assert.equal((await closed)[0], 0)
  assert.equal(await session(address.port), firstToken)
})
