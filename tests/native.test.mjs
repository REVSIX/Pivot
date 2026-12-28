import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, copyFile, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { WebSocket } from 'ws'
import { createWorkbench } from '../server/app.ts'
import { base } from '../scripts/runtime.mjs'
import { csv } from '../client/src/model.ts'

test('MuJoCo HTTP run, concurrent request, CSV export and verified terminal conversion', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'pivot-native-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await copyFile(path.join(base, 'examples/pendulum/pendulum.xml'), path.join(root, 'arm.xml'))
  const { server, close } = await createWorkbench({ root })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(close)
  const url = 'http://127.0.0.1:' + server.address().port
  const { token } = await (await fetch(url + '/api/session')).json()
  const opts = {
    method: 'POST',
    headers: { 'X-Pivot-Token': token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder: '.', file: 'arm.xml' }),
  }
  const responses = await Promise.all([fetch(url + '/api/run', opts), fetch(url + '/api/run', opts)])
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409])
  const capture = await responses.find((r) => r.ok).json()
  assert.ok(capture.frames.length > 100)
  const file = path.join(root, 'arm run.csv')
  await writeFile(file, csv(capture))
  const { stdout } = await promisify(execFile)(process.execPath, [
    path.join(base, 'scripts/mcap.mjs'),
    file,
  ])
  assert.match(stdout, new RegExp(capture.frames.length + ' samples verified'))
  const mcap = await readFile(path.join(root, 'arm run.mcap'))
  assert.equal(mcap.subarray(0, 8).toString('hex'), '894d434150300d0a')
})
test('authenticated editor saves a buffer in the selected folder', { timeout: 40000 }, async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'pivot-editor-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(path.join(root, 'notes.txt'), 'initial-line\n')
  const { server, close } = await createWorkbench({ root })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(close)
  const url = 'http://127.0.0.1:' + server.address().port
  const { token } = await (await fetch(url + '/api/session')).json()
  const socket = new WebSocket(
    url.replace('http:', 'ws:') + '/editor?folder=.&file=notes.txt',
    'pivot.' + token,
    { origin: url },
  )
  let sent = false
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.terminate()
      reject(new Error('Timed out waiting for Neovim to save and exit.'))
    }, 30000)
    socket.on('error', reject)
    socket.on('message', (data, binary) => {
      if(!binary)socket.send(JSON.stringify({type:'ack',count:data.toString().length}))
      if (!binary && !sent && data.toString().includes('initial')) {
        sent = true
        const command = ':call append(line("$"), "saved by LazyVim")\r:wqa\r'
        socket.send(JSON.stringify({ type: 'input', data: command }))
      }
    })
    socket.on('close', (code, reason) => {
      clearTimeout(timeout)
      if (code === 1000) resolve()
      else reject(new Error(reason.toString()))
    })
  })
  assert.match(await readFile(path.join(root, 'notes.txt'), 'utf8'), /saved by LazyVim/)
})

test('terminal backpressure preserves output and process exit across a stalled reader',{timeout:180000},async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'pivot-flow-'))
  const payload='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.~'
  const rowSize=8+1+payload.length+1
  const count=Math.ceil((Number(process.env.PIVOT_FLOW_TEST_BYTES)||50*1024*1024)/rowSize)
  const pauseMs=Number(process.env.PIVOT_FLOW_TEST_PAUSE_MS)||10000
  await writeFile(path.join(root,'flood.mjs'),`
import {writeSync} from 'node:fs'
const payload=${JSON.stringify(payload)}
for(let start=0;start<${count};start+=500){
  let batch=''
  for(let i=start;i<Math.min(start+500,${count});i++)batch+='R'+String(i).padStart(7,'0')+':'+payload+'\\n'
  const bytes=Buffer.from(batch)
  for(let offset=0;offset<bytes.length;)offset+=writeSync(1,bytes,offset,bytes.length-offset)
}
process.exitCode=7
`)
  const wb=await createWorkbench({root})
  wb.server.listen(0,'127.0.0.1');await once(wb.server,'listening')
  const origin='http://127.0.0.1:'+wb.server.address().port
  const {token}=await(await fetch(origin+'/api/session')).json()
  const ws=new WebSocket(origin.replace('http:','ws:')+'/terminal?folder=.&runFile=flood.mjs','pivot.'+token,{origin})
  t.after(async()=>{ws.terminate();await wb.close();await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:100})})
  const initial=process.memoryUsage().rss
  let peak=initial,pausePeak=initial,seen=0,carry='',paused=false,resumed=false,firstMismatch
  const complete=new Promise((resolve,reject)=>{
    ws.on('error',reject)
    ws.on('message',(data,binary)=>{
      if(binary){
        if(data.toString()==='ready'&&!paused){
          paused=true;ws.pause()
          setTimeout(()=>{resumed=true;ws.resume()},pauseMs)
        }
        return
      }
      const text=data.toString()
      // PTYs may add CR and terminal escape sequences. Match full records, not decoration.
      const combined=carry+text
      const rows=/R(\d{7}):([a-zA-Z0-9_.~\-]{66})/g
      let match,end=0
      while((match=rows.exec(combined))){
        if(Number(match[1])!==seen||match[2]!==payload)firstMismatch??={expected:seen,actual:match[1]}
        seen++;end=rows.lastIndex
      }
      carry=combined.slice(Math.max(end,combined.length-256))
      ws.send(JSON.stringify({type:'ack',count:text.length}))
    })
    ws.on('close',(code,reason)=>resolve({code,reason:reason.toString()}))
  })
  const sampler=setInterval(()=>{const rss=process.memoryUsage().rss;peak=Math.max(peak,rss);if(paused&&!resumed)pausePeak=Math.max(pausePeak,rss)},50)
  try{
    const {code,reason}=await complete
    assert.ok(paused&&resumed,'the reader must resume before exit')
    assert.equal(code,1011);assert.equal(reason,'Process exited (7).')
    assert.equal(firstMismatch,undefined)
    assert.equal(seen,count,'every record should arrive in order')
    assert.ok(pausePeak-initial<32*1024*1024,'service RSS must stay bounded during pause')
    assert.ok(peak-initial<96*1024*1024,'service RSS must stay bounded')
    t.diagnostic(JSON.stringify({records:seen,sourceBytes:count*rowSize,pauseMs,pausePeakDelta:pausePeak-initial,peakDelta:peak-initial}))
  }finally{clearInterval(sampler)}
})

test('Ctrl+C is delivered while terminal output waits for ACKs',{timeout:30000},async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'pivot-flow-interrupt-'))
  await writeFile(path.join(root,'interrupt.mjs'),`
import {writeFileSync} from 'node:fs'
process.on('SIGINT',()=>{
  writeFileSync('interrupted.txt','received')
  process.exit(23)
})
const chunk=('abcde12345'.repeat(7)+'\\n').repeat(500)
function pump(){
  if(process.stdout.write(chunk))setTimeout(pump,1)
  else process.stdout.once('drain',()=>setTimeout(pump,1))
}
pump()
setInterval(()=>{},1000)
`)
  const wb=await createWorkbench({root})
  wb.server.listen(0,'127.0.0.1');await once(wb.server,'listening')
  const origin='http://127.0.0.1:'+wb.server.address().port
  const {token}=await(await fetch(origin+'/api/session')).json()
  const ws=new WebSocket(origin.replace('http:','ws:')+'/terminal?folder=.&runFile=interrupt.mjs','pivot.'+token,{origin})
  t.after(async()=>{ws.terminate();await wb.close();await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:100})})
  let pending=0,interrupt=false,draining=false,timer
  const result=await new Promise((resolve,reject)=>{
    ws.on('error',reject)
    ws.on('message',(data,binary)=>{
      if(binary)return
      const count=data.toString().length
      if(draining){ws.send(JSON.stringify({type:'ack',count}));return}
      pending+=count
      if(!interrupt&&pending>=512*1024){
        interrupt=true
        ws.send(JSON.stringify({type:'input',data:'\x03'}))
        // The input is sent while the producer is paused; resume output later
        // so even a process with synchronous stdout can handle its signal.
        timer=setTimeout(()=>{
          draining=true
          if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:'ack',count:pending}))
        },500)
      }
    })
    ws.on('close',(code,reason)=>{clearTimeout(timer);resolve({code,reason:reason.toString()})})
  })
  assert.ok(interrupt,'must reach high water before interrupt')
  assert.equal(await readFile(path.join(root,'interrupted.txt'),'utf8'),'received')
  assert.equal(result.reason,'Process exited (23).')
})
