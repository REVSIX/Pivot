// Exercise the installed desktop, its owned service, and profile restoration.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,mkdir,readFile} from 'node:fs/promises'
import {createServer} from 'node:net'
import os from 'node:os'
import path from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {parseArgs} from 'node:util'

const {positionals:[exe,nextExe],values:{app}}=parseArgs({
  options:{app:{type:'string'}},allowPositionals:true,
})
if(!exe) throw new Error('Usage: node packaging/smoke.mjs <installed Pivot.exe> [new Pivot.exe] [--app <checkout>]')
const scratch=await mkdtemp(path.join(os.tmpdir(),'pivot-desktop-smoke-'))
const profile=path.join(scratch,'profile'), root=path.join(scratch,'robot project')
const otherRoot=path.join(scratch,'second robot project')
await Promise.all([mkdir(root),mkdir(otherRoot)])
async function freePort() {
  const socket=createServer()
  socket.listen(0,'127.0.0.1');await once(socket,'listening')
  const port=socket.address().port
  await new Promise(resolve=>socket.close(resolve))
  return port
}
async function pageTarget(child,debugPort,state) {
  const debuggerBase='http://127.0.0.1:'+debugPort
  for(let i=0;i<160;i++){
    if(child.exitCode!==null || child.signalCode!==null)
      throw new Error('Pivot exited before loading the workbench: '+(child.exitCode ?? child.signalCode))
    const startupError=await readFile(path.join(state,'startup-error.txt'),'utf8').catch(()=>null)
    if(startupError)throw new Error('Pivot startup failed:\n'+startupError)
    try {
      const targets=await (await fetch(debuggerBase+'/json/list',{signal:AbortSignal.timeout(1000)})).json()
      const page=targets.find(t=>t.type==='page' && t.url.startsWith('http://127.0.0.1:') && /pivot/i.test(t.title))
      if(page)return page
    }catch {}
    await wait(200)
  }
  throw new Error('Desktop did not load the workbench.')
}
async function verifyProject(origin,token,expectedRoot) {
  const response=await fetch(origin+'/api/project?folder=.',{
    headers:{'X-Pivot-Token':token},signal:AbortSignal.timeout(5000),
  })
  assert.equal(response.status,200)
  const project=await response.json()
  assert.equal(project.rootName,path.basename(expectedRoot))
}
async function session(host,args,expectedRoot,state,visit) {
  const t0=performance.now()
  const debugPort=await freePort()
  const child=spawn(host,app?['--app',path.resolve(app),...args]:args,{
    env:{...process.env,PIVOT_DESKTOP_PROFILE:profile,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+debugPort},
    stdio:'ignore',
  })
  const ended=once(child,'exit')
  let cdp
  try {
    const page=await pageTarget(child,debugPort,state)
    const origin=new URL(page.url).origin
    cdp=new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((resolve,reject)=>{cdp.onopen=resolve;cdp.onerror=reject})
    let id=0
    async function evaluate(expression) {
      const req=++id
      const reply=new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{cdp.removeEventListener('message',receive);reject(new Error('CDP timed out.'))},5000)
        function receive(e){
          const msg=JSON.parse(e.data)
          if(msg.id!==req)return
          clearTimeout(timer);cdp.removeEventListener('message',receive)
          if(msg.error || msg.result.exceptionDetails)reject(new Error('CDP evaluation failed'))
          else resolve(msg.result.result.value)
        }
        cdp.addEventListener('message',receive)
      })
      cdp.send(JSON.stringify({id:req,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))
      return reply
    }
    // An upgrade check also starts the previous release, which signs in differently.
    let token
    for(let attempt=0;attempt<50&&!token;attempt++){
      token=await evaluate("sessionStorage.getItem('pivot.session')")
      if(!token)token=(await (await fetch(origin+'/api/session')).json()).token
      if(!token)await wait(100)
    }
    assert.ok(token,'The window did not get access')
    assert.equal(await evaluate('location.hash+location.search'),'','The launch link must leave the address')
    await verifyProject(origin,token,expectedRoot)
    const visible=await evaluate('document.body.innerText')
    assert.match(visible,/simulation/i)
    assert.match(visible,/pivot/i)
    console.log('Workbench loaded in '+Math.round(performance.now()-t0)+' ms at '+origin)
    await visit?.({origin,token,evaluate})
    // The test workspace is empty. It is safe to close without interactive unsaved-session prompts.
    await evaluate("window.addEventListener('beforeunload', e=>e.stopImmediatePropagation(), true);window.chrome.webview.postMessage('close');true")
    const timeout=Symbol('timeout')
    const result=await Promise.race([ended,wait(12000,timeout,{ref:false})])
    assert.notEqual(result,timeout,'Host did not close')
    assert.equal(result[0],0)
    await assert.rejects(fetch(origin+'/api/session'))
    return origin
  }finally{
    cdp?.close()
    if(child.exitCode===null && child.signalCode===null)child.kill()
  }
}
const first=await session(exe,['--root',root],root,profile,async({evaluate})=>{
  if(nextExe) await evaluate("localStorage.setItem('pivot.theme',JSON.stringify('nord'));true")
})
const current=nextExe??exe
const second=await session(current,[],root,profile,async primary=>{
  if(nextExe){
    for(let attempt=0;attempt<30;attempt++){
      if(await primary.evaluate("document.getElementById('active-theme')?.textContent==='Nord'"))break
      await wait(100)
    }
    assert.equal(await primary.evaluate("document.getElementById('active-theme').textContent"),'Nord')
    console.log('The upgraded desktop applied the previous theme.')
  }
  await session(current,['--root',otherRoot],otherRoot,path.join(profile,'windows','1'),async other=>{
    assert.notEqual(primary.origin,other.origin)
    assert.notEqual(primary.token,other.token)
    await verifyProject(primary.origin,primary.token,root)
  })
  await verifyProject(primary.origin,primary.token,root)
  assert.match(await primary.evaluate('document.body.innerText'),/simulation/i)
  console.log('Closing the second workspace kept the first workbench and its service alive.')
})
assert.equal(first,second)
assert.ok((await readFile(path.join(profile,'window.xml'),'utf8')).includes(root))
console.log('Desktop launch, service shutdown, origin and project restoration passed.')
