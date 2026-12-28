import { Router } from 'express'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { base, pythonPath } from '../scripts/runtime.mjs'
import { Fault } from './workspace.ts'
import type { Grant } from './access.ts'
import type { SerialReading } from './serial-telemetry.ts'

export interface Point {seq:number; name:string; t:number; value:number|null; unit:string; source?:LiveSource}
/** Values that the service receives from a device. They use one arrival clock per project. */
export type LiveSource='serial'|'viam'
const PREFIX={serial:'Serial/',viam:'Viam/'}
function mcap(samples:Point[]){
  const python=pythonPath()
  if(!python)throw new Fault('Configure the Pivot Python environment to export MCAP.',503)
  if(samples.some(p=>p.t>=2**64/1e9))throw new Fault('A telemetry timestamp is outside the MCAP range.',422)
  return new Promise<Buffer>((resolve,reject)=>{
    const child=execFile(python,['-I','-X','utf8',path.join(base,'simulator/telemetry_mcap.py')],{
      encoding:'buffer',timeout:10000,maxBuffer:8*1024*1024,windowsHide:true,
    },(error,stdout,stderr)=>{
      if(error)reject(new Fault(
        stderr.includes("No module named 'mcap'")?
          'Install simulator/mcap-requirements.txt in the Pivot Python environment.':
          'Could not write the MCAP download.',503))
      else resolve(stdout)
    })
    child.stdin?.on('error',()=>{})
    child.stdin?.end(JSON.stringify(samples),'utf8')
  })
}

function telemetryCsv(samples:Point[],units:boolean){
  const quote=(value:string)=>'"'+value.replaceAll('"','""')+'"'
  if(units)return ['Timestamp,Key,Value,Unit',...samples.map(p=>[p.t,quote(p.name),p.value??'',quote(p.unit)].join(','))].join('\r\n')+'\r\n'
  // AdvantageScope 26 splits on LF and comma instead of interpreting CSV quoting.
  const key=(name:string)=>name.replaceAll('%','%25').replaceAll(',','%2C')
  return ['Timestamp,Key,Value',...samples.map(p=>[p.t,key(p.name),p.value??'null'].join(','))].join('\n')+'\n'
}

type LiveReading=Omit<SerialReading,'value'>&{value:number|null}
const CAPACITY=8192
const MAX_CHANNELS=128
// Keep diagnostic history bounded independently of accepted channels.
const MAX_REJECTED_NAMES=128
class Series {
  private ring=new Array<Point>(CAPACITY)
  private channels=new Map<string,Point>()
  private live=new Map<string,Point>()
  private liveStart?:number
  private rejectedNames=new Set<string>()
  private rejectedOverflow=false
  cursor=0
  add(batch:Omit<Point,'seq'>[]){
    let count=0
    const rejected=new Set<string>()
    for(const p of batch){
      if(!this.channels.has(p.name)&&this.channels.size>=MAX_CHANNELS){
        rejected.add(p.name)
        if(this.rejectedNames.size<MAX_REJECTED_NAMES)this.rejectedNames.add(p.name)
        else if(!this.rejectedNames.has(p.name))this.rejectedOverflow=true
        continue
      }
      const point={...p,seq:++this.cursor}
      this.ring[(point.seq-1)%CAPACITY]=point;this.channels.set(point.name,point)
      count++
    }
    return {cursor:this.cursor,count,rejected:[...rejected]}
  }
  addLive(source:LiveSource,readings:LiveReading[]){
    const now=performance.now()
    const t=(now-(this.liveStart??=now))/1000
    for(const {name,value,unit} of readings){
      const key=PREFIX[source]+name,previous=this.live.get(key)
      if(!previous&&this.live.size>=512)continue
      const point:Point={seq:++this.cursor,name:key,value,unit:unit||previous?.unit||'',t,source}
      this.ring[(point.seq-1)%CAPACITY]=point
      this.live.set(key,point)
    }
  }
  snapshot(after:number){
    const first=Math.max(1,this.cursor-CAPACITY+1)
    const samples:Point[]=[]
    for(let seq=Math.max(first,after+1);seq<=this.cursor;seq++)samples.push(this.ring[(seq-1)%CAPACITY])
    return {samples,channels:[...this.channels.values(),...this.live.values()],cursor:this.cursor,dropped:Math.max(0,first-1-after),rejected:[...this.rejectedNames],rejectedOverflow:this.rejectedOverflow,signalLimit:MAX_CHANNELS}
  }
}
function scope(value:unknown){
  if(typeof value!=='string'||value.length>1024||!value || (value!=='.' && value.split('/').some(s=>!s||s.startsWith('.'))) || /[\\:\x00-\x1f]/.test(value))throw new Fault('Use a project-relative telemetry scope.')
  return value
}
/** A producer reports on the project it was started in and no other. */
export function ownProject(grant:Grant|undefined,folder:unknown){
  if(grant?.scope==='telemetry'&&folder!==grant.folder)throw new Fault('This access belongs to another project.',403)
}
function points(value:unknown):Omit<Point,'seq'>[]{
  if(!Array.isArray(value)||!value.length||value.length>128)throw new Fault('Send 1–128 samples per batch.')
  return value.map(p=>{
    if(!p||typeof p.name!=='string'||!p.name.trim()||p.name.length>96||/[\x00-\x1f]/.test(p.name)||
       typeof p.t!=='number'||!Number.isFinite(p.t)||p.t<0||(p.value!==null&&(typeof p.value!=='number'||!Number.isFinite(p.value)))||
       typeof p.unit!=='string'||p.unit.length>24||/[\x00-\x1f]/.test(p.unit))throw new Fault('Invalid numerical telemetry sample.')
    return {name:p.name,t:p.t,value:p.value,unit:p.unit}
  })
}
export function createTelemetry(){
  const router=Router(), scopes=new Map<string,Series>()
  let monitoredFolder: string|undefined
  function remember(key:string,series:Series){
    // Reads do not keep abandoned project scopes alive.
    scopes.delete(key);scopes.set(key,series)
    if(scopes.size>8)scopes.delete(scopes.keys().next().value!)
  }
  router.get('/telemetry',(req,res)=>{
    ownProject(res.locals.grant,req.query.folder??'.')
    const key=scope(req.query.folder??'.'),after=Number(req.query.after??0)
    if(!Number.isSafeInteger(after)||after<0)throw new Fault('Invalid telemetry cursor.')
    const series=scopes.get(key)
    const state=series?series.snapshot(after>series.cursor?0:after):{samples:[],channels:[],cursor:0,dropped:0,rejected:[],rejectedOverflow:false,signalLimit:MAX_CHANNELS}
    res.json({...state,serialMonitor:monitoredFolder===key})
  })
  router.post('/telemetry',(req,res)=>{
    ownProject(res.locals.grant,req.body?.folder)
    const key=scope(req.body?.folder), batch=points(req.body?.samples)
    const series=scopes.get(key)??new Series()
    const result=series.add(batch)
    remember(key,series)
    res.json(result)
  })
  router.post('/telemetry/clear',(req,res)=>{
    scopes.delete(scope(req.body?.folder))
    res.json({cursor:0})
  })
  router.get('/telemetry/export/:format',async(req,res)=>{
    const format=req.params.format
    if(format!=='csv'&&format!=='csv-advantagescope'&&format!=='mcap')throw new Fault('Choose CSV, CSV for AdvantageScope, or MCAP.',404)
    const samples=scopes.get(scope(req.query.folder??'.'))?.snapshot(0).samples
    if(!samples?.length)throw new Fault('No telemetry to export.',404)
    const data=format==='mcap'?await mcap(samples):telemetryCsv(samples,format==='csv')
    const name=format==='csv'?'pivot-telemetry.csv':format==='csv-advantagescope'?'pivot-telemetry-advantagescope.csv':'pivot-telemetry.mcap'
    res.attachment(name)
      .type(format==='mcap'?'application/octet-stream':'text/csv')
      .set('X-Pivot-Samples',String(samples.length)).send(data)
  })
  return {router,serialMonitor(folder: string, open: boolean){
    if(open)monitoredFolder=folder
    else if(monitoredFolder===folder)monitoredFolder=undefined
  },ingest(source:LiveSource,folder:string,readings:LiveReading[]){
    // Directory browsing also permits a few special dotfolders which have no telemetry scope.
    let key:string
    try { key=scope(folder) } catch { return }
    const series=scopes.get(key)??new Series()
    series.addLive(source,readings)
    remember(key,series)
  }}
}
export function telemetryRoutes(){return createTelemetry().router}
export function telemetryEnv(folder:string,host:string,token:string,python=pythonPath()){
  const sdk=path.join(base,'telemetry'), bins=[path.join(sdk,'bin')]
  if(python)bins.push(path.dirname(python))
  return {PIVOT_TELEMETRY_URL:'http://'+host,PIVOT_TELEMETRY_TOKEN:token,PIVOT_TELEMETRY_FOLDER:folder,
    PIVOT_SIMULATOR_DIR:path.join(base,'simulator'),
    PIVOT_PYTHON:python||'',PYTHONPATH:[sdk,process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
    PATH:[...bins,process.env.PATH].filter(Boolean).join(path.delimiter)}
}
