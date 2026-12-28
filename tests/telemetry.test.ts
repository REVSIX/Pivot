import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { telemetryRoutes } from '../server/telemetry.ts'

test('telemetry validates whole batches and provides bounded project-local cursors', async t => {
  const app=express()
  app.use(express.json({limit:'64kb'}),telemetryRoutes())
  const server=app.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())))
  const url='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/telemetry'
  const post=(samples:unknown[],folder='arm')=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({samples,folder})})
  const sample={name:'torque',unit:'N·m',t:.02,value:1.25}
  assert.equal((await post([sample,{...sample,value:'invalid'}])).status,400)
  assert.equal((await (await fetch(url+'?folder=arm')).json()).cursor,0)
  for(let i=0;i<65;i++){
    const response=await post(Array.from({length:128},(_,j)=>({...sample,t:(i*128+j)/1000})))
    assert.equal(response.status,200)
  }
  const latest=await (await fetch(url+'?folder=arm&after=8318')).json()
  assert.deepEqual(latest.samples.map((s:{seq:number})=>s.seq),[8319,8320])
  const window=await (await fetch(url+'?folder=arm')).json()
  assert.equal(window.samples.length,8192);assert.equal(window.dropped,128)
  assert.equal(window.channels.length,1);assert.equal(window.channels[0].value,1.25)
  assert.equal((await (await fetch(url+'?folder=other')).json()).samples.length,0)
})

test('invalid markers persist as null, do not corrupt adjacent samples, and export as empty CSV fields', async t => {
  const app=express()
  app.use(express.json(),telemetryRoutes())
  const server=app.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())))
  const url='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/telemetry'
  const samples=[1,null,3,null].map((value,t)=>({name:'error',unit:'rad',t,value}))
  const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({folder:'.',samples})})
  assert.equal(response.status,200)
  const state=await (await fetch(url)).json()
  assert.deepEqual(state.samples.map((p:{value:number|null})=>p.value),[1,null,3,null])
  assert.equal(state.channels[0].value,null)
  const csv=await fetch(url+'/export/csv')
  assert.equal(csv.status,200)
  assert.equal(await csv.text(),'Timestamp,Key,Value,Unit\r\n0,"error",1,"rad"\r\n1,"error",,"rad"\r\n2,"error",3,"rad"\r\n3,"error",,"rad"\r\n')
  const advantageScope=await fetch(url+'/export/csv-advantagescope')
  assert.equal(advantageScope.status,200)
  assert.equal(await advantageScope.text(),'Timestamp,Key,Value\n0,error,1\n1,error,null\n2,error,3\n3,error,null\n')
})

test('telemetry CSV formats preserve names with quoting or reversible escapes', async t => {
  const app=express()
  app.use(express.json({limit:'64kb'}),telemetryRoutes())
  const server=app.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())))
  const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/telemetry'
  const samples=[{name:'arm, "left"',unit:'N·m',t:.5,value:2},{name:'torque',unit:'',t:1,value:-1.5},{name:'arm%2C "left"',unit:'',t:2,value:0}]
  await fetch(base,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({samples,folder:'arm'})})
  const withUnits=await fetch(base+'/export/csv?folder=arm')
  assert.match(withUnits.headers.get('content-disposition')??'',/pivot-telemetry\.csv/)
  assert.equal(await withUnits.text(),'Timestamp,Key,Value,Unit\r\n0.5,"arm, ""left""",2,"N·m"\r\n1,"torque",-1.5,""\r\n2,"arm%2C ""left""",0,""\r\n')
  const advantageScope=await fetch(base+'/export/csv-advantagescope?folder=arm')
  assert.equal(advantageScope.headers.get('content-type'),'text/csv; charset=utf-8')
  assert.match(advantageScope.headers.get('content-disposition')??'',/pivot-telemetry-advantagescope\.csv/)
  assert.equal(await advantageScope.text(),'Timestamp,Key,Value\n0.5,arm%2C "left",2\n1,torque,-1.5\n2,arm%252C "left",0\n')
})

test('signal limit preserves known samples, reports rejected names once per batch and resets on clear', async t => {
  const app=express()
  app.use(express.json(),telemetryRoutes())
  const server=app.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())))
  const url='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/telemetry'
  const sample=(name:string,value=1)=>({name,unit:'',t:1,value})
  const post=async(samples:unknown[],folder='arm')=>{
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({samples,folder})})
    assert.equal(response.status,200)
    return response.json()
  }
  const snapshot=async(after=0,folder='arm')=>(await fetch(url+'?folder='+folder+'&after='+after)).json()
  assert.deepEqual(await post(Array.from({length:127},(_,i)=>sample('joint/'+i))),{cursor:127,count:127,rejected:[]})
  assert.deepEqual(await post([sample('last'),sample('extra'),sample('joint/0',2),sample('extra'),sample('last',3)]),
    {cursor:130,count:3,rejected:['extra']})
  assert.deepEqual(await post([sample('extra'),sample('another')]),{cursor:130,count:0,rejected:['extra','another']})
  const state=await snapshot(127)
  assert.deepEqual(state.samples.map(({name,value,seq}:{name:string;value:number;seq:number})=>[name,value,seq]),
    [['last',1,128],['joint/0',2,129],['last',3,130]])
  assert.equal(state.channels.length,128)
  assert.deepEqual(state.rejected,['extra','another'])
  assert.equal(state.signalLimit,128)
  assert.equal(state.rejectedOverflow,false)
  assert.deepEqual((await snapshot(130)).rejected,['extra','another'])
  assert.deepEqual((await snapshot(0,'other')).rejected,[])
  await fetch(url+'/clear',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({folder:'arm'})})
  assert.deepEqual((await snapshot()).rejected,[])
  assert.deepEqual(await post([sample('extra')]),{cursor:1,count:1,rejected:[]})
})

test('rejected names remain bounded but each batch reports every rejected name', async t => {
  const app=express()
  app.use(express.json(),telemetryRoutes())
  const server=app.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())))
  const url='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/telemetry'
  const post=async(prefix:string)=> {
    const samples=Array.from({length:128},(_,i)=>({name:prefix+i,t:1,unit:'',value:1}))
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({folder:'.',samples})})
    assert.equal(response.status,200);return response.json()
  }
  await post('known/')
  assert.equal((await post('rejected/')).rejected.length,128)
  const overflow=await post('overflow/')
  assert.equal(overflow.count,0);assert.equal(overflow.rejected.length,128)
  const state=await (await fetch(url+'?after=128')).json()
  assert.equal(state.rejected.length,128)
  assert.equal(state.rejectedOverflow,true)
  assert.equal(state.cursor,128)
  assert.equal(state.samples.length,0)
})
