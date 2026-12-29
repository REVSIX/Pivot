import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp,readFile,realpath,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import express from 'express'
import { base,pythonPath } from '../scripts/runtime.mjs'
import { liveSimulationRoutes } from '../server/live-simulation.ts'
import { FrameBuffer } from '../server/frame-buffer.ts'
import { telemetryEnv,telemetryRoutes } from '../server/telemetry.ts'
import { createWorkbench } from '../server/app.ts'
import { createAccess } from '../server/access.ts'
import { openWorkbench } from './session.ts'
import { WebSocket } from 'ws'

const exec=promisify(execFile)
test('Run in Embedded Viewer streams an unchanged passive-viewer script and its sensors', {timeout:20000},async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'pivot-embedded-'))
  await writeFile(path.join(root,'passive demo.py'),`
import sys
from pathlib import Path
import mujoco
import mujoco.viewer

assert sys.argv[1:] == ["--label", "two words"]
assert Path(__file__).parent.resolve() == Path.cwd().resolve()
model = mujoco.MjModel.from_xml_string("""
<mujoco>
 <worldbody><body><joint name="hinge"/><geom size=".1" pos=".12 0 0" mass=".1"/></body></worldbody>
 <actuator><motor name="drive" joint="hinge"/></actuator>
 <sensor><jointpos name="angle" joint="hinge"/></sensor>
</mujoco>
""")
data = mujoco.MjData(model)
with mujoco.viewer.launch_passive(model, data) as viewer:
    with viewer.lock():
        viewer.opt.flags[mujoco.mjtVisFlag.mjVIS_CONTACTPOINT] = 1
    data.ctrl[0] = .1
    for _ in range(10):
        assert viewer.is_running()
        mujoco.mj_step(model, data)
        viewer.sync()
print("Passive viewer script completed")
`)
  const wb=await createWorkbench({root})
  t.after(async()=>{await wb.close();await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:100})})
  const {origin,token}=await openWorkbench(wb)
  const run=randomUUID()
  const query=new URLSearchParams({folder:'.',runFile:'passive demo.py',embedded:run,args:JSON.stringify(['--label','two words'])})
  const ws=new WebSocket(origin.replace('http:','ws:')+'/terminal?'+query,'pivot.'+token,{origin})
  t.after(()=>ws.terminate())
  let output=''
  ws.on('message',(data,binary)=>{if(!binary){const text=data.toString();output+=text;ws.send(JSON.stringify({type:'ack',count:text.length}))}})
  const [code,reason]=await once(ws,'close')
  assert.equal(code,1000,reason.toString()+'\n'+output)
  const get=async suffix=>(await fetch(origin+'/api/'+suffix,{headers:{'X-Pivot-Token':token}})).json()
  const recording=await get('sim/active?folder=.&run='+run)
  assert.equal(recording.state,'closed')
  assert.equal(recording.capture.control,'passive')
  assert.equal(recording.capture.source.script,'passive demo.py')
  assert.ok(recording.capture.frames.at(-1).t>0)
  assert.ok(recording.capture.frames.at(-1).q[0]>0)
  const {channels}=await get('telemetry?folder=.')
  for(const name of ['MuJoCo/joint/hinge/position','MuJoCo/joint/hinge/velocity','MuJoCo/actuator/drive/control','MuJoCo/actuator/drive/force','MuJoCo/sensor/angle'])
    assert.ok(channels.some(channel=>channel.name===name),name)
})
async function service(t,root=path.join(base,'examples'),timing={}) {
  const workspace=await realpath(root)
  const access=createAccess(),app=express(),live=liveSimulationRoutes(workspace,()=>host,access,timing)
  const token=access.exchange(access.launch()),producer=access.producer('pendulum',timing.run)
  app.use((req,res,next)=>{res.locals.grant=access.find(req.get('X-Pivot-Token'));res.locals.grant?next():res.status(403).end()})
  app.use((req,res,next)=>timing.stall?.(req.path)?setTimeout(()=>res.status(503).end(),800):next())
  app.use('/api',express.json({limit:'64kb'}),live.router,telemetryRoutes())
  const server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{live.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve))})
  const host='127.0.0.1:'+server.address().port
  async function call(suffix,body){
    const res=await fetch('http://'+host+'/api/'+suffix,{method:body?'POST':'GET',
      headers:{'Content-Type':'application/json','X-Pivot-Token':suffix.startsWith('sim/external')?producer.token:token},body:body&&JSON.stringify(body)})
    if(!res.ok)throw new Error((await res.text())+' HTTP '+res.status)
    return res.json()
  }
  return {call,access,env:{...process.env,...telemetryEnv('pendulum',host,producer.token)}}
}
test('model preview reads the initial pose without executing a project controller',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'pivot-preview-test-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await writeFile(path.join(root,'terrain.xml'),'<mujoco><worldbody><geom type="box" size="1 1 .1"/></worldbody></mujoco>')
  await writeFile(path.join(root,'train.py'),'# --pivot-live\nraise RuntimeError("controller executed")\n')
  const {call}=await service(t,root)
  const preview=await call('sim/preview',{folder:'.',file:'terrain.xml'})
  assert.equal(preview.frames.length,1)
  assert.equal(preview.frames[0].t,0)
  assert.equal(preview.joints.length,0)
  assert.equal(preview.geoms.length,1)
  await assert.rejects(call('sim/open',{folder:'.',file:'terrain.xml'}),/controller executed/)
})
test('live MuJoCo opens, steps one dt, advances continuously, pauses, resets and closes',async t=>{
  const {call}=await service(t)
  const opened=await call('sim/open',{folder:'pendulum',file:'pendulum.xml'})
  assert.equal(opened.state,'paused')
  assert.equal(opened.capture.frames[0].t,0)
  assert.equal(opened.capture.actuators.length,2)
  assert.equal(opened.capture.frames[0].xyz[0].length,3)
  assert.deepEqual(opened.capture.frames[0].actuatorForce,[.24,-.11])
  const url='sim/'+opened.id
  const act=(action,extra={})=>call(url+'/action',{action,...extra})
  const one=await act('step',{after:0})
  assert.equal(one.frames[0].t,opened.capture.dt)
  await act('speed',{speed:2})
  await act('play')
  let moving
  for(let n=0;n<20;n++){
    await new Promise(r=>setTimeout(r,25))
    moving=await call(url+'?after=1')
    if(moving.cursor>3)break
  }
  assert.ok(moving.frames.at(-1).t>one.frames[0].t)
  assert.notDeepEqual(moving.frames.at(-1).q,one.frames[0].q)
  const frozen=await act('pause')
  await new Promise(r=>setTimeout(r,60))
  assert.equal((await call(url+'?after='+frozen.cursor)).frames.length,0)
  const reset=await act('reset')
  assert.equal(reset.cursor,frozen.cursor+1);assert.equal(reset.epoch,1);assert.deepEqual(reset.frames[0],opened.capture.frames[0])
  assert.equal((await act('close')).state,'closed')
})
test('SDK sends real batched samples and CLI lists, graphs and records them',async t=>{
  const {call,env}=await service(t)
  const dir=await mkdtemp(path.join(tmpdir(),'pivot-telem-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const python=pythonPath(), cli=path.join(base,'telemetry/telem.py')
  assert.ok(python)
  const src='import ide_telem as ide\nfor i in range(200):\n torque=i/4\n ide.log(torque,unit="N·m",timestamp=i/40)\nassert ide.flush()'
  await exec(python,['-c',src],{env,cwd:dir})
  const data=await call('telemetry?folder=pendulum')
  assert.equal(data.samples.length,200);assert.equal(data.channels[0].name,'torque')
  const command=async(...args)=>(await exec(python,[cli,...args],{env,cwd:dir})).stdout
  assert.match(await command('list'),/torque\s+49\.75/)
  assert.match(await command('graph','torque'),/last 49.75/)
  await command('record','captured.csv','--seconds','0.1')
  const records=(await readFile(path.join(dir,'captured.csv'),'utf8')).trimEnd().split('\n')
  assert.equal(records.length,201)
  assert.equal(records[0],'Timestamp,Key,Value')
  assert.equal(records.at(-1),'4.975,torque,49.75')
})

test('terminal viewer keeps a monotonic cursor across resets and rejects malformed frames',async t=>{
  const {call}=await service(t)
  const capture=await call('sim/preview',{folder:'pendulum',file:'pendulum.xml'})
  const frame=capture.frames[0]
  const {id}=await call('sim/external',{folder:'pendulum',capture})
  const url='sim/'+id
  const send=(epoch,frame)=>call('sim/external/frame',{id,epoch,frame})
  for(let i=0;i<5;i++)await send(0,{...frame,t:i+1})
  const before=await call(url)
  const reset=await call(url+'/action',{action:'reset',after:before.cursor})
  assert.equal(reset.epoch,1);assert.equal(reset.cursor,before.cursor);assert.equal(reset.frames.length,0)
  await send(0,{...frame,t:99})
  await send(1,{...frame,t:.02})
  const after=await call(url+'?after='+before.cursor)
  assert.equal(after.epoch,1);assert.equal(after.cursor,before.cursor+1)
  assert.deepEqual(after.frames.map(f=>f.t),[.02])
  await assert.rejects(send(1,'junk'),/Invalid simulation frame.*HTTP 400/s)
  await assert.rejects(send(1,undefined),/Invalid simulation frame.*HTTP 400/s)
  await assert.rejects(send(1,{...frame,p:[[1]]}),/Invalid simulation frame.*HTTP 400/s)
  assert.equal((await call(url)).cursor,after.cursor)
  await call(url+'/action',{action:'pause'})
  await call(url+'/action',{action:'reset'})
  await call(url+'/action',{action:'reset'})
  await send(3,{...frame,t:.01})
  const twice=await call(url+'?after='+after.cursor)
  assert.equal(twice.epoch,3);assert.deepEqual(twice.frames.map(f=>f.t),[.01])
  const buffer=new FrameBuffer({...capture,frames:[frame]})
  buffer.add(Array.from({length:2050},(_,i)=>({...frame,t:i+1})))
  assert.equal(buffer.snapshot(-1).frames.length,2048)
  const cursor=buffer.cursor();buffer.reset([{...frame,t:0}])
  assert.equal(buffer.cursor(),cursor+1);assert.equal(buffer.epoch,1)
  assert.deepEqual(buffer.snapshot(cursor).frames.map(f=>f.t),[0])
})
test('a playing model keeps the view, and a project worker loses access when it ends',async t=>{
  const {call}=await service(t)
  const model=await call('sim/open',{folder:'pendulum',file:'pendulum.xml'})
  const viewer={folder:'pendulum',capture:model.capture}
  await call('sim/'+model.id+'/action',{action:'play'})
  await assert.rejects(call('sim/external',viewer),/HTTP 409/)
  await call('sim/'+model.id+'/action',{action:'pause'})
  assert.ok((await call('sim/external',viewer)).id)

  const root=await mkdtemp(path.join(tmpdir(),'pivot-worker-access-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await writeFile(path.join(root,'arm.xml'),'<mujoco/>')
  await writeFile(path.join(root,'train.py'),`# --pivot-live
import os, urllib.request
token = os.environ["PIVOT_TELEMETRY_TOKEN"]
request = urllib.request.Request(os.environ["PIVOT_TELEMETRY_URL"] + "/api/telemetry?folder=.", headers={"X-Pivot-Token": token})
with urllib.request.urlopen(request) as response:
    assert response.status == 200
open("token.txt", "w").write(token)
raise RuntimeError("worker ended")
`)
  const project=await service(t,root)
  await assert.rejects(project.call('sim/open',{folder:'.',file:'arm.xml'}),/worker ended/)
  assert.equal(project.access.find(await readFile(path.join(root,'token.txt'),'utf8')),undefined)
})
test('external viewer silence is stale, not stopped, and heartbeat delivers Stop',async t=>{
  const {call}=await service(t,undefined,{staleMs:50})
  const capture=await call('sim/preview',{folder:'pendulum',file:'pendulum.xml'})
  const {id}=await call('sim/external',{folder:'pendulum',capture})
  await new Promise(r=>setTimeout(r,100))
  assert.equal((await call('sim/'+id)).state,'stale')
  assert.equal((await call('sim/external/heartbeat',{id,epoch:0})).stop,false)
  assert.equal((await call('sim/'+id)).state,'playing')
  await call('sim/'+id+'/action',{action:'stop'})
  assert.equal((await call('sim/external/heartbeat',{id,epoch:0})).stop,true)
})

test('a passive viewer shows the starting pose without mj_forward and leaves the script data alone',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'pivot-first-pose-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const python=pythonPath()
  assert.ok(python)
  const frames=[]
  for(const forward of [true,false]){
    const run=randomUUID()
    const {call,env}=await service(t,undefined,{run})
    const script=path.join(dir,forward?'forward.py':'plain.py')
    await writeFile(script,`
import mujoco
import mujoco.viewer
import numpy as np
model=mujoco.MjModel.from_xml_string("""<mujoco><worldbody>
 <body name="arm" pos="0 0 2"><joint/><geom size=".1" pos=".3 0 0"/><site name="tip" pos=".3 0 0"/></body>
 <body name="target" mocap="true" pos="1 0 0"><geom size=".1"/></body>
</worldbody></mujoco>""")
data=mujoco.MjData(model)
data.qpos[0]=.5
data.mocap_pos[0]=[0,3,1]
${forward?'mujoco.mj_forward(model,data)':''}
names=[name for name in dir(data) if isinstance(getattr(data,name),np.ndarray)]
before={name:getattr(data,name).copy() for name in names}
with mujoco.viewer.launch_passive(model,data) as viewer:
    viewer.sync()
for name in names:
    assert np.array_equal(before[name],getattr(data,name),equal_nan=True), name+" changed"
`)
    await exec(python,[path.join(base,'telemetry/run_python.py'),script],{env:{...env,PIVOT_EMBEDDED_RUN:run},cwd:dir})
    const {capture}=await call('sim/active?folder=pendulum&run='+run)
    assert.equal(capture.frames.length,2)
    frames.push(capture.frames)
  }
  const [forward,plain]=frames
  assert.deepEqual(forward[0].xyz[0],[0,0,2])
  assert.deepEqual(forward[0].xyz[1],[0,3,1])
  for(const frame of plain){
    assert.deepEqual(frame.xyz,forward[0].xyz)
    assert.deepEqual(frame.quat,forward[0].quat)
  }
})

const longViewerTest=process.env.PIVOT_LONG_VIEWER_TEST==='1'
for(const embedded of [false,true])test((embedded?'embedded':'terminal')+' viewer survives a stalled service and slow sync; Stop reaches the loop',{timeout:longViewerTest?70000:20000},async t=>{
  const slowSeconds=longViewerTest?45:1.6
  let blocked=false
  const run=randomUUID()
  const {call,env}=await service(t,undefined,{staleMs:600,run,stall:route=>blocked&&route.startsWith('/api/sim/external')})
  const dir=await mkdtemp(path.join(tmpdir(),'pivot-viewer-contact-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const script=path.join(dir,'loop.py')
  await writeFile(script,`
import time
import mujoco
${embedded?'import mujoco.viewer':'from pivot_viewer import launch_passive'}
model=mujoco.MjModel.from_xml_string('<mujoco><worldbody><body><joint/><geom size=".1"/></body></worldbody></mujoco>')
data=mujoco.MjData(model)
with ${embedded?'mujoco.viewer.launch_passive(model,data)':'launch_passive(model,data,"model.xml")'} as viewer:
    viewer.sync()
    with viewer.lock():
        time.sleep(${slowSeconds})
    assert viewer.is_running(), "slow sync killed the script"
    start=time.monotonic()
    while viewer.is_running() and time.monotonic()-start<10:
        mujoco.mj_step(model,data)
        before=time.monotonic()
        viewer.sync()
        assert time.monotonic()-before<.2, "sync blocked on network"
        time.sleep(.025)
    assert not viewer.is_running(), "Stop was not delivered"
    print(f"viewer loop stopped at {time.time_ns() // 1_000_000}", flush=True)
print("viewer loop survived and stopped")
`)
  const python=pythonPath()
  assert.ok(python)
  const process=exec(python,embedded?[path.join(base,'telemetry/run_python.py'),script]:[script],{env:{...env,PIVOT_EMBEDDED_RUN:run},cwd:dir})
  // Attach a rejection handler immediately; the script may fail during setup.
  void process.catch(()=>{})
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  let active
  for(let i=0;i<40;i++){
    active=await call('sim/active?folder=pendulum'+(embedded?'&run='+run:''))
    if(active.id)break
    await wait(100)
  }
  assert.ok(active.id)
  await wait(longViewerTest?44000:900)
  assert.equal((await call('sim/'+active.id)).state,'playing')
  blocked=true
  await wait(longViewerTest?5000:1300)
  assert.equal((await call('sim/'+active.id)).state,'stale')
  // Embedded: Stop while disconnected; terminal: recover then Stop.
  if(embedded)await call('sim/'+active.id+'/action',{action:'stop'})
  let start=Date.now()
  blocked=false
  if(!embedded){
    for(let i=0;i<20;i++){if((await call('sim/'+active.id)).state==='playing')break;await wait(100)}
    assert.equal((await call('sim/'+active.id)).state,'playing')
    start=Date.now()
    await call('sim/'+active.id+'/action',{action:'stop'})
  }
  const {stdout}=await process
  assert.match(stdout,/viewer loop survived and stopped/)
  const stopped=Number(stdout.match(/viewer loop stopped at (\d+)/)?.[1])
  assert.ok(Number.isFinite(stopped)&&stopped>=start&&stopped-start<1000,'Stop should reach the cooperative loop within 1 second of service availability')
})
