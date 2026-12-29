import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, symlink, realpath, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { get } from 'node:http'
import { execFileSync } from 'node:child_process'
import { WebSocket } from 'ws'
import { createWorkbench } from '../server/app.ts'
import { exchange, openWorkbench } from './session.ts'
import { inside, project, example } from '../server/workspace.ts'
import { csv, type Capture } from '../client/src/model.ts'

test('folder resolution confines canonical paths, including junctions', async (t) => {
  const scratch = await mkdtemp(path.join(tmpdir(), 'pivot-path-'))
  t.after(() => rm(scratch, { recursive: true, force: true }))
  const root = await realpath(
    (await mkdir(path.join(scratch, 'root'), { recursive: true })) as string,
  )
  const outside = await mkdir(path.join(scratch, 'external'), { recursive: true })
  await writeFile(path.join(root, 'ok file.xml'), 'test')
  await symlink(outside!, path.join(root, 'escape'), 'junction')
  assert.equal(await inside(root, 'ok file.xml', 'file'), path.join(root, 'ok file.xml'))
  for (const rel of [
    '../external',
    '.git',
    'C:/outside',
    'x\\y',
    path.resolve(scratch),
    'escape',
    './bad',
    'node_modules',
  ]) {
    await assert.rejects(inside(root, rel, 'directory'))
  }
})
test('project status uses the chosen Git folder and omits private entries', async (t) => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'pivot-git-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', '-b', 'test-branch', root])
  await writeFile(path.join(root, 'robot.xml'), 'ok')
  await writeFile(path.join(root, '.env'), 'private')
  const p = await project(root, '.')
  assert.deepEqual(p.files, ['robot.xml'])
  assert.deepEqual(p.folders, [])
  assert.equal(p.git?.branch, 'test-branch')
  assert.equal(p.git?.changed, 2)
})
test('local API enforces host, origin, session and file restrictions', async (t) => {
  const wb = await createWorkbench({ root: path.dirname(example) })
  t.after(wb.close)
  const { origin: url, token } = await openWorkbench(wb)
  const wrongHost = await new Promise<number | undefined>((resolve, reject) => {
    get(url + '/api/session', { headers: { Host: 'evil.example' } }, (res) => {
      res.resume()
      resolve(res.statusCode)
    }).on('error', reject)
  })
  assert.equal(wrongHost, 403)
  assert.equal(
    (await fetch(url + '/api/session', { headers: { Origin: 'https://evil.example' } })).status,
    403,
  )
  assert.equal((await fetch(url + '/api/project')).status, 403)
  const headers = { 'X-Pivot-Token': token, 'Content-Type': 'application/json' }
  assert.deepEqual(await (await fetch(url + '/api/session', { headers })).json(), { initial: 'pendulum' })
  assert.equal((await fetch(url + '/api/project?folder=..', { headers })).status, 400)
  const p = await (await fetch(url + '/api/project?folder=pendulum', { headers })).json()
  assert.equal(p.demo, true)
  assert.ok(p.files.includes('pendulum.xml'))
  const bad = await fetch(url + '/api/run', {
    method: 'POST',
    headers,
    body: JSON.stringify({ folder: 'pendulum', file: '../bad.xml' }),
  })
  assert.equal(bad.status, 400)
  for (const [origin, protocol] of [
    [url, 'pivot.invalid'],
    ['https://example.com', 'pivot.' + token],
  ]) {
    const ws = new WebSocket(url.replace('http:', 'ws:') + '/editor?folder=pendulum', protocol, {
      origin,
    })
    await assert.rejects(once(ws, 'open'), /403/)
  }
})
test('without a launch secret, nothing on the computer gets access', async (t) => {
  const wb = await createWorkbench({ root: path.dirname(example) })
  t.after(wb.close)
  const { origin } = await openWorkbench(wb)
  const anonymous = await fetch(origin + '/api/session')
  assert.equal(anonymous.status, 403)
  assert.doesNotMatch(await anonymous.text(), /[0-9a-f]{64}/)
  for (const [method, route] of [
    ['GET', 'project'], ['POST', 'file'], ['POST', 'telemetry'], ['POST', 'sim/external'], ['POST', 'session/launch'],
    ['HEAD', 'session'], ['GET', 'missing'],
  ]) assert.equal((await fetch(origin + '/api/' + route, { method })).status, 403, route)

  const launch = wb.access.launch()
  const attempt = (body: string, headers: Record<string, string> = {}) =>
    fetch(origin + '/api/session/exchange', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, body,
    }).then((response) => response.status)
  const body = JSON.stringify({ launch })
  assert.equal(await attempt(body, { Origin: 'http://127.0.0.1:1' }), 403)
  assert.equal(await attempt(body, { Origin: 'null' }), 403)
  assert.equal(await attempt(body, { 'Content-Type': 'text/plain' }), 403)
  assert.equal(await attempt('{'), 400)
  assert.equal(await attempt(JSON.stringify({ launch: 'x'.repeat(2000) })), 413)
  for (const value of [undefined, null, '', [launch], launch.toUpperCase() + ' ', 'a'.repeat(64)])
    assert.equal(await attempt(JSON.stringify({ launch: value })), 403)
  assert.equal((await fetch(origin + '/api/session/exchange', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
  })).status, 403, 'a missing origin is refused')
  assert.equal((await fetch(origin + '/api/session?launch=' + launch)).status, 403)
  // Refusals above don't spend the secret. Of two windows racing for it, one wins.
  assert.deepEqual((await Promise.all([attempt(body), attempt(body)])).sort(), [200, 403])
  assert.equal(await attempt(body), 403)
})
test('each window has its own access, and none survives expiry or a restart', async (t) => {
  const expired = await createWorkbench({ root: path.dirname(example), launchMs: 0 })
  t.after(expired.close)
  await assert.rejects(openWorkbench(expired), /403/)

  const wb = await createWorkbench({ root: path.dirname(example) })
  t.after(wb.close)
  const { origin, token: first } = await openWorkbench(wb)
  const status = async (url: string, token: string) =>
    (await fetch(url + '/api/session', { headers: { 'X-Pivot-Token': token } })).status
  const { launch } = await (await fetch(origin + '/api/session/launch', {
    method: 'POST', headers: { 'X-Pivot-Token': first },
  })).json()
  const second = await exchange(origin, launch)
  assert.notEqual(first, second)
  // A reload presents the same credential again.
  for (const token of [first, second, first, second]) assert.equal(await status(origin, token), 200)
  const unused = wb.access.launch()
  await wb.close()

  const next = await createWorkbench({ root: path.dirname(example) })
  t.after(next.close)
  const restarted = await openWorkbench(next)
  assert.equal(await status(restarted.origin, first), 403)
  await assert.rejects(exchange(restarted.origin, unused), /403/)
})
test('telemetry access reaches its own project and nothing else', async (t) => {
  const wb = await createWorkbench({ root: path.dirname(example) })
  t.after(wb.close)
  const { origin, token } = await openWorkbench(wb)
  const run = '00000000-0000-4000-8000-000000000001'
  const a = wb.access.producer('pendulum'), b = wb.access.producer('pendulum')
  const embedded = wb.access.producer('pendulum', run)
  const controller = wb.access.producer('pendulum', undefined, false)
  const call = async (token: string, method: string, route: string, body?: object) => {
    const response = await fetch(origin + '/api/' + route, {
      method, headers: { 'X-Pivot-Token': token, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    })
    return { status: response.status, data: await response.json().catch(() => undefined) }
  }
  const batch = (folder: string) => ({ folder, samples: [{ name: 'torque', t: 0, value: 1, unit: 'N·m' }] })
  assert.equal((await call(a.token, 'POST', 'telemetry', batch('pendulum'))).status, 200)
  assert.equal((await call(a.token, 'GET', 'telemetry?folder=pendulum')).data.samples.length, 1)
  assert.equal((await call(token, 'GET', 'telemetry?folder=pendulum')).data.samples.length, 1)
  for (const folder of ['.', './pendulum', 'Pendulum', 'pendulum/', '../examples/pendulum'])
    assert.equal((await call(a.token, 'POST', 'telemetry', batch(folder))).status, 403, folder)
  for (const suffix of ['', '?folder=.', '?folder=pendulum&folder=.', '?folder[]=pendulum'])
    assert.equal((await call(a.token, 'GET', 'telemetry' + suffix)).status, 403, suffix)

  for (const [method, route] of [
    ['GET', 'session'], ['POST', 'session/launch'], ['GET', 'project'], ['GET', 'tree'], ['GET', 'file?path=pendulum.xml'],
    ['POST', 'file'], ['GET', 'git'], ['POST', 'git'], ['GET', 'diff'], ['POST', 'clone'], ['GET', 'tasks'],
    ['GET', 'platformio'], ['GET', 'themes/monkeytype'], ['POST', 'run'], ['POST', 'telemetry/clear'],
    ['GET', 'telemetry/export/csv'], ['POST', 'sim/preview'], ['POST', 'sim/open'], ['GET', 'sim/active?folder=pendulum'],
    ['GET', 'sim/any'], ['POST', 'sim/any/action'], ['POST', 'sim/external/action'], ['GET', 'missing'],
    // The router ignores case and a trailing slash. The policy doesn't.
    ['HEAD', 'telemetry?folder=pendulum'], ['PUT', 'telemetry'], ['GET', 'telemetry/?folder=pendulum'],
    ['GET', 'Telemetry?folder=pendulum'], ['GET', '%74elemetry?folder=pendulum'], ['POST', 'telemetry/clear/'],
    ['POST', 'telemetry/../file'], ['POST', 'telemetry%2F..%2Ffile'],
  ]) assert.equal((await call(a.token, method, route, method === 'POST' ? { folder: 'pendulum' } : undefined)).status, 403, method + ' ' + route)
  assert.equal((await call(token, 'GET', 'missing')).status, 404)
  for (const endpoint of ['/terminal?folder=pendulum', '/editor?folder=pendulum'])
    for (const protocol of ['pivot.' + a.token, 'pivot.', [`pivot.${token}`, 'other']]) {
      const ws = new WebSocket(origin.replace('http:', 'ws:') + endpoint, protocol, { origin })
      await assert.rejects(once(ws, 'open'), /403|invalid/i)
    }

  const capture: Capture = JSON.parse(
    await readFile(new URL('../client/public/pendulum.capture.json', import.meta.url), 'utf8'),
  )
  capture.frames = capture.frames.slice(0, 1)
  const open = (token: string, more = {}) => call(token, 'POST', 'sim/external', { folder: 'pendulum', capture, ...more })
  assert.equal((await open(token)).status, 403, 'a window does not produce frames')
  assert.equal((await open(a.token, { folder: '.' })).status, 403)
  assert.equal((await open(a.token, { run })).status, 403, 'only the run that Pivot started may use its ID')
  const { id, epoch } = (await open(a.token)).data
  const message = { id, epoch, frame: capture.frames[0] }
  for (const route of ['frame', 'heartbeat']) {
    assert.equal((await call(a.token, 'POST', 'sim/external/' + route, message)).status, 200)
    assert.equal((await call(b.token, 'POST', 'sim/external/' + route, message)).status, 410)
  }
  await call(b.token, 'POST', 'sim/external/close', { id })
  assert.equal((await open(b.token)).status, 409, 'another live viewer keeps the view')
  assert.equal((await call(token, 'GET', 'sim/' + id)).data.state, 'playing')
  assert.equal((await open(embedded.token, { run: run.replace('1', '2') })).status, 403)
  const started = (await open(embedded.token, { run })).data
  assert.equal((await call(controller.token, 'POST', 'telemetry', batch('pendulum'))).status, 200)
  assert.equal((await open(controller.token)).status, 403, 'controller cannot replace an embedded viewer')
  assert.equal((await open(controller.token, { run })).status, 403)
  controller.revoke()
  assert.equal((await call(token, 'GET', 'sim/active?folder=pendulum&run=' + run)).data.id, started.id)
  assert.equal((await call(a.token, 'POST', 'sim/external/frame', message)).status, 410)

  embedded.revoke()
  assert.equal((await call(embedded.token, 'POST', 'telemetry', batch('pendulum'))).status, 403)
  assert.equal((await call(token, 'GET', 'sim/' + started.id)).data.state, 'closed')
  assert.equal((await open(a.token)).status, 200, 'the view is free again')
  assert.equal((await call(b.token, 'POST', 'telemetry', batch('pendulum'))).status, 200, 'other programs keep their access')
})
test('a terminal program gets telemetry access that ends with its terminal', { timeout: 30000 }, async (t) => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'pivot-access-')))
  await writeFile(path.join(root, 'probe.mjs'), `
import { writeFileSync, renameSync } from 'node:fs'
writeFileSync('env.tmp', JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([name])=>name.startsWith('PIVOT_')))))
renameSync('env.tmp', 'env.json')
setInterval(() => {}, 1000)
`)
  const wb = await createWorkbench({ root })
  const { origin, token } = await openWorkbench(wb)
  const ws = new WebSocket(origin.replace('http:', 'ws:') + '/terminal?folder=.&runFile=probe.mjs&controller=1', 'pivot.' + token, { origin })
  t.after(async () => {
    ws.terminate()
    await wb.close()
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  await once(ws, 'open')
  let text = ''
  for (let i = 0; i < 100 && !text; i++) {
    await wait(100)
    text = await readFile(path.join(root, 'env.json'), 'utf8').catch(() => '')
  }
  assert.ok(text, 'the program did not start')
  assert.ok(!text.includes(token), 'a program must not receive workspace access')
  const producer = JSON.parse(text).PIVOT_TELEMETRY_TOKEN
  assert.equal(JSON.parse(text).PIVOT_EMBEDDED_RUN, undefined)
  assert.equal(wb.access.find(producer)?.viewer, false, 'controller launch must not get viewer authority')
  const status = async (route: string) =>
    (await fetch(origin + '/api/' + route, { headers: { 'X-Pivot-Token': producer } })).status
  assert.equal(await status('telemetry'), 200)
  assert.equal(await status('project'), 403)
  ws.close()
  await once(ws, 'close')
  for (let i = 0; i < 50 && (await status('telemetry')) !== 403; i++) await wait(50)
  assert.equal(await status('telemetry'), 403)
})
test('AdvantageScope table preserves every reference sample on simulation time', async () => {
  const r: Capture = JSON.parse(
    await readFile(new URL('../client/public/pendulum.capture.json', import.meta.url), 'utf8'),
  )
  const [header, ...rows] = csv(r).trimEnd().split('\n')
  assert.equal(header, 'Timestamp,/Sim/qpos/0,/Sim/qvel/0,/Sim/qpos/1,/Sim/qvel/1')
  assert.equal(rows.length, r.frames.length)
  r.frames.forEach((frame, i) => {
    assert.deepEqual(rows[i].split(',').map(Number), [
      frame.t,
      frame.q[0],
      frame.v[0],
      frame.q[1],
      frame.v[1],
    ])
    if (i) assert.ok(frame.t > r.frames[i - 1].t)
  })
})
