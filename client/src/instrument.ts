import {clipCapture,csv,mediaFilename,type Capture,type Frame,type Project} from './model.ts'
import {bindCamera,createCamera,scene,tint} from './plot.ts'
import {DebugView} from './debug.ts'
import {api,choices,download,el,message,node,pref,readPref,report,run,type Action} from './ui.ts'
import {icon} from './icons.ts'
import {builtInModel,builtInModels} from '../../shared/models.ts'
import {exportClip,exportStill,type ClipFormat,type MediaView} from './simulation-media.ts'
interface Update {epoch:number;offset:number;frames:Frame[];cursor:number;state:string;speed:number;error?:string}
type Clip={format:ClipFormat;capture:Capture;start:number;end:number}
export class Instrument{
 project?:Project;file='';capture?:Capture;index=0;liveId='';cursor=-1;offset=0;state='Reference';camera=createCamera(readPref('projection','3d'));trace=readPref('trajectory',false);showOrigins=readPref('bodyOrigins',false)
 debug=new DebugView(i=>run(()=>this.seek(i)));private generation=0;private timer=0;private replayTimer=0;private replaying=false;private polling=false;private locked=false;private following=true;private external=false
 private previewRequest?:AbortController
 private embeddedRun?:string
 private embeddedSession?:string
 private pendingStop=false
 private externalStopPending=false
 private frameEpoch=0
 private clip?:Clip
 private exportingClip=false
 constructor(){this.camera.followRoot=readPref('followRoot',false);bindCamera(el<HTMLCanvasElement>('scene'),this.camera,()=>this.paint());new ResizeObserver(()=>this.paint()).observe(el('scene'))
 for(const b of document.querySelectorAll<HTMLButtonElement>('[data-projection]'))b.onclick=()=>{this.camera.mode=b.dataset.projection as '2d'|'3d';pref('projection',this.camera.mode);this.paint()}
 el('pick-model').onclick=()=>this.models()
 el('select-model').onclick=()=>this.models()
 el('center-camera').onclick=()=>{Object.assign(this.camera,createCamera(this.camera.mode));this.paint()}
 el('simulation-download').onclick=()=>this.mediaOptions()
 el('cancel-clip').onclick=()=>this.cancelClip()
 el('confirm-clip').onclick=()=>run(()=>this.saveClip())
 for(const edge of ['start','end'] as const){
  const slider=el<HTMLInputElement>('clip-'+edge)
  slider.oninput=()=>this.moveClipEdge(edge,slider.valueAsNumber)
 }
 this.bindClipHandles()
 el('sim-menu').onclick=()=>choices('Simulation',[
  {label:this.camera.followRoot?'Use fixed camera':'Follow robot root',do:()=>{this.camera.followRoot=!this.camera.followRoot;pref('followRoot',this.camera.followRoot);this.paint()}},
  {label:this.showOrigins?'Hide body origins':'Show body origins',do:()=>{this.showOrigins=!this.showOrigins;pref('bodyOrigins',this.showOrigins);this.paint()}},
  {label:'Toggle trajectory',do:()=>{this.trace=!this.trace;pref('trajectory',this.trace);this.paint()}},
  {label:'Export CSV',do:()=>this.exportCsv()},
 ])
 el('play').onclick=()=>run(()=>this.transport())
 el('sim-reset').onclick=()=>run(()=>this.act('reset'))
 el('step').onclick=()=>run(()=>this.seek(this.index+1));el('back').onclick=()=>run(()=>this.seek(this.index-1));el('rewind').onclick=()=>run(()=>this.seek(0))
 el('latest').onclick=()=>{if(this.clip){run(()=>this.seek(this.clip!.end));return}this.stopReplay();this.following=true;this.index=Math.max(0,(this.capture?.frames.length||1)-1);this.paint()}
 el<HTMLSelectElement>('speed').onchange=()=>{if(!this.clip)run(()=>this.act('speed'))}
 el<HTMLInputElement>('timeline').oninput=e=>run(()=>this.seek(+(e.target as HTMLInputElement).value));el('export').onclick=()=>this.exportCsv();el('export-mcap').onclick=()=>run(()=>this.debug.export('mcap'));el('clear-telemetry').onclick=()=>run(()=>this.debug.clear())
 window.addEventListener('pagehide',()=>{if(this.liveId&&!this.external)void fetch('/api/sim/'+this.liveId+'/action',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','X-Pivot-Token':this.sessionToken},body:'{"action":"close"}'}).catch(()=>{})})
 window.setInterval(()=>void this.attachExternal(),500)
 }
 sessionToken=''
 async setProject(p:Project){
  const generation=await this.release()
  if(generation!==this.generation)return
  this.project=p;this.file=readPref('model.'+p.folder,p.demo?'pendulum.xml':'');this.debug.setProject(p.folder);this.capture=undefined;this.index=0;this.state='Ready'
  if(p.demo&&this.file==='pendulum.xml'){
   const result=await fetch('/pendulum.capture.json')
   if(result.ok){
    const capture:Capture=await result.json()
    if(generation!==this.generation)return
    this.capture=capture;this.state='Reference'
   }
  }
  if(generation!==this.generation)return
  this.info();this.paint()
  if(this.file&&!this.capture)void this.loadPreview(p,this.file,generation)
 }
 async release(keepPendingRun=false){const generation=++this.generation;if(!keepPendingRun)this.embeddedRun=undefined;this.embeddedSession=undefined;this.clip=undefined;this.pendingStop=false;this.externalStopPending=false;this.frameEpoch=0;this.previewRequest?.abort();this.previewRequest=undefined;clearInterval(this.timer);this.stopReplay();const id=this.liveId;this.liveId='';this.cursor=-1;this.offset=0;this.following=true;this.external=false;if(id)await api('sim/'+id+'/action',{action:'close'}).catch(()=>{});return generation}
 prepareEmbedded(run:string){
  this.embeddedRun=run
  this.embeddedSession=undefined
 }
 async finishEmbedded(run:string){
  if(run!==this.embeddedRun)return
  await this.attachExternal()
  if(run!==this.embeddedRun)return
  const id=this.embeddedSession
  this.embeddedRun=undefined
  this.embeddedSession=undefined
  if(id&&id===this.liveId){
   const result=await api<Update>('sim/'+id+'/action',{action:'close',after:this.cursor}).catch(()=>undefined)
   if(id===this.liveId&&result)this.accept(result)
  }
 }
 private async attachExternal(){
  const generation=this.generation,run=this.embeddedRun
  const blocked=()=>this.locked||!!this.previewRequest||(run?!!this.embeddedSession:!!(this.liveId||this.clip))
  if(!this.project||!this.sessionToken||blocked())return
  try{
   const params=new URLSearchParams({folder:this.project.folder})
   if(run)params.set('run',run)
   const data=await api<{id?:string;capture?:Capture;epoch:number;cursor:number;offset:number;state:string}>('sim/active?'+params)
   if(!data.id||!data.capture||blocked()||generation!==this.generation||run!==this.embeddedRun)return
   if(run)this.embeddedSession=data.id
   clearInterval(this.timer)
   this.clip=undefined
   this.stopReplay();this.external=data.state!=='closed';this.liveId=this.external?data.id:'';this.capture=data.capture;this.frameEpoch=data.epoch;this.cursor=data.cursor;this.offset=data.offset;this.index=Math.max(0,data.capture.frames.length-1);this.following=true
   this.state=data.state==='closed'?'Stopped':data.state==='paused'?'Paused':data.state==='stale'?'Stale':'Running'
   this.info();this.paint();if(this.liveId)this.pollLoop()
  }catch{}
 }
 private stopReplay(){clearInterval(this.replayTimer);this.replaying=false}
 async stop(){
  const replaying=this.replaying
  this.stopReplay()
  if(replaying)this.paint()
  if(!this.liveId&&!this.locked)await this.attachExternal()
  if(this.locked){this.pendingStop=true;return true}
  if(!this.liveId)return replaying
  if(this.external)await this.act('stop')
  else if(this.state==='Running')await this.act('pause')
  return true
 }
 private transport(){
  if(this.replaying){this.stopReplay();this.paint();return}
  if(this.clip){this.replay();return}
  if(this.state==='Running')return this.act('pause')
  if(this.capture&&!this.following&&this.index<this.capture.frames.length-1){this.replay();return}
  if(this.capture?.control==='passive'&&!this.liveId){this.index=0;this.replay();return}
  if(this.capture&&this.state==='Reference'){this.index=0;this.replay();return}
  return this.act('play')
 }
 private replay(){
  this.stopReplay();this.following=false;this.replaying=true
  if(this.clip&&(this.index<this.clip.start||this.index>=this.clip.end))this.index=this.clip.start
  this.paint()
  let last=performance.now()
  this.replayTimer=window.setInterval(()=>{
   const clip=this.clip,frames=(clip?.capture??this.capture)?.frames
   const wraps=!!clip&&this.index>=clip.end
   const nextIndex=wraps?clip.start:this.index+1
   if(!frames?.[nextIndex]){this.stopReplay();this.paint();return}
   const dt=wraps?frames[clip.start+1].t-frames[clip.start].t:frames[nextIndex].t-frames[this.index].t
   const delay=Math.max(10,dt*1000/Number(el<HTMLSelectElement>('speed').value))
   const now=performance.now()
   if(now-last>=delay){last=now;this.index=nextIndex;this.paint()}
  },10)
 }
 modelMoved(from:string,to:string){
  if(!this.project||this.file!==from&&!this.file.startsWith(from+'/'))return
  this.file=to+this.file.slice(from.length);pref('model.'+this.project.folder,this.file);this.info();this.paint()
 }
 async model(file:string,start=false){
  const project=this.project
  if(!project)return
  const generation=await this.release()
  if(generation!==this.generation)return
  this.file=file;pref('model.'+project.folder,file);this.capture=undefined;this.index=0;this.state='Ready';this.info();this.paint()
  if(start)await this.act('play')
  else await this.loadPreview(project,file,generation)
 }
 private async loadPreview(project:Project,file:string,generation:number){
  const request=this.previewRequest=new AbortController()
  this.state='Loading preview';this.paint()
  try{
   const capture=await api<Capture>('sim/preview',{folder:project.folder,file},request.signal)
   if(generation===this.generation){this.capture=capture;this.state='Preview'}
  }catch(error){
   if(generation===this.generation){this.state='Preview unavailable';report(error)}
  }finally{
   if(this.previewRequest===request){this.previewRequest=undefined;this.info();this.paint()}
  }
 }
 runModel(){
  if(this.clip)this.cancelClip()
  if(!this.file&&!this.liveId){this.models(true);return}
  return this.act('play')
 }
 models(start=false){
  const project=this.project
  if(!project)return
  const select=async(file:string)=>{
   if(this.project!==project)return
   await this.model(file,start)
  }
  const entries=(files:string[]):Action[]=>[
   ...files.filter(path=>/\.xml$/i.test(path)).map(path=>({label:path,key:this.file===path?'Selected':'Project',do:()=>select(path)})),
   ...Object.entries(builtInModels).map(([id,model])=>({label:model.label,key:this.file===id?'Selected':'Built-in',do:()=>select(id)})),
  ]
  const refresh=choices('Select MJCF model',entries(project.files),'Filter project and built-in models…')
  run(async()=>{
   const pending=['.'],files:string[]=[]
   let scanned=0
   while(pending.length&&scanned++<128&&this.project===project){
    const {entries:listed}=await api<{entries:{kind:string;path:string}[]}>('tree?'+new URLSearchParams({folder:project.folder,path:pending.shift()!}))
    for(const entry of listed){
     if(entry.kind==='directory')pending.push(entry.path)
     else if(/\.xml$/i.test(entry.path))files.push(entry.path)
    }
   }
   if(this.project===project)refresh(entries(files))
  })
 }
 async act(action:string){if(this.locked||this.previewRequest)return;if((action==='reset'||action==='step')&&this.liveId&&this.capture?.control==='passive'){message('The Python script controls physics. Use the timeline to step through recorded frames.');return}if(action==='step'&&this.clip)return this.seek(this.index+1);if(action==='reset'&&this.clip)this.cancelClip();if(action!=='play'&&!this.liveId)return;if(!this.project||(!this.file&&!this.liveId)){message('Select an MJCF model first.');return}
 this.locked=true;this.paintTransport();const gen=this.generation
 try{
 if(!this.liveId){if(action==='pause')return
 const opened=await api<{id:string;capture:Capture;epoch:number;cursor:number;offset:number;state:string}>('sim/open',{folder:this.project.folder,file:this.file});if(this.generation!==gen){await api('sim/'+opened.id+'/action',{action:'close'}).catch(()=>{});return}
 this.liveId=opened.id;this.capture=opened.capture;this.frameEpoch=opened.epoch;this.cursor=opened.cursor;this.offset=opened.offset;this.index=this.capture.frames.length-1;this.state='Paused';this.info();this.debug.log('MuJoCo loaded '+this.file);this.pollLoop()}
 if(this.pendingStop&&action==='play'){this.pendingStop=false;action='pause'}
 this.stopReplay();if(action!=='pause')this.following=true;const result=await api<Update>('sim/'+this.liveId+'/action',{action,after:this.cursor,speed:Number(el<HTMLSelectElement>('speed').value)});if(gen!==this.generation)return;this.accept(result);if(action==='stop')this.externalStopPending=false;this.debug.log('Simulation '+action+' · '+(this.capture?.frames[this.index]?.t??0).toFixed(3)+' s')
 }catch(e){
  if(gen!==this.generation)return
  const pending=!!this.embeddedRun&&!this.embeddedSession
  if(!pending){report(e);this.debug.log(String(e))}
  if(this.external){if(action==='stop')this.externalStopPending=true;this.state='Stale';this.paint()}
  else if(this.liveId){
   const generation=await this.release(pending)
   if(generation===this.generation){this.state='Stopped';this.paint()}
  }
 }finally{
  this.locked=false;this.paintTransport()
  if(this.pendingStop){this.pendingStop=false;if(this.external)await this.act('stop');else if(this.state==='Running')await this.act('pause')}
 }}
 private pollLoop(){clearInterval(this.timer);this.timer=window.setInterval(()=>void this.poll(),50)}
 private lastPoll=0
 private async poll(){if(!this.liveId||this.locked||this.polling||document.hidden)return;if(this.state!=='Running'&&performance.now()-this.lastPoll<(this.external?500:20000))return
 this.polling=true;this.lastPoll=performance.now();const id=this.liveId
 try{
  const data=this.externalStopPending?await api<Update>('sim/'+id+'/action',{action:'stop',after:this.cursor}):await api<Update>('sim/'+id+'?after='+this.cursor)
  if(id===this.liveId&&!this.locked){if(data.state==='closed')this.externalStopPending=false;this.accept(data)}
 }catch(e){
  if(id!==this.liveId)return
  if(this.external){this.state='Stale';this.paint();return}
  const pending=!!this.embeddedRun&&!this.embeddedSession
  const generation=await this.release(pending)
  if(generation!==this.generation)return
  this.state='Stopped';this.paint()
  if(pending)await this.attachExternal()
  else report(e)
 }finally{this.polling=false}}
 private accept(data:Update){if(!this.capture||data.epoch<this.frameEpoch||data.cursor<this.cursor)return
 const reset=data.epoch!==this.frameEpoch;this.frameEpoch=data.epoch
 if(reset){this.stopReplay();this.clip=undefined;this.following=true}
 if(reset||data.offset>this.cursor+1){this.capture.frames=data.frames.slice();this.offset=data.offset}
 else{const skip=Math.max(0,this.cursor+1-data.offset);this.capture.frames.push(...data.frames.slice(skip));const extra=this.capture.frames.length-2048;if(extra>0){this.capture.frames.splice(0,extra);this.offset+=extra}}
 this.cursor=data.cursor;if(this.following)this.index=Math.max(0,this.capture.frames.length-1);this.state=data.state==='playing'?'Running':data.state==='paused'?'Paused':data.state==='closed'?'Stopped':data.state==='stale'?'Stale':data.state;if(data.state==='closed'){clearInterval(this.timer);this.liveId='';this.external=false}this.paint();if(data.error)this.debug.log(data.error)}
 async seek(index:number){this.stopReplay();if(this.state==='Running')await this.act('pause');if(!this.capture)return;this.following=false;this.index=Math.max(this.clip?.start??0,Math.min(index,this.clip?.end??this.capture.frames.length-1));this.paint()}
 info(){el('model-name').textContent=this.capture?.title||builtInModel(this.file)?.label||this.file||'No model';el('joints').replaceChildren();el('actuators').replaceChildren();el('solver').replaceChildren()
 const add=(id:string,label:string,value:string,color?:string)=>{const row=node('div','','field'),left=node('span',label);if(color){const s=node('i','','swatch');s.style.background=color;left.prepend(s)}row.append(left,node('output',value));el(id).append(row)}
 const c=this.capture;if(!c)return;c.joints.forEach((j,i)=>add('joints',j.name,'',tint(i)));if(c.actuators?.length){el('actuators').append(node('h3','Actuators'));c.actuators.forEach(a=>add('actuators',a.name,'—'))}add('solver','Δt',(c.dt*1000).toFixed(1)+' ms');add('solver','Hz',String(Math.round(1/c.dt)));add('solver','method',c.integrator)}
 paint(){const c=this.clip?.capture??this.capture,f=c?.frames[this.index],canvas=el<HTMLCanvasElement>('scene');for(const b of document.querySelectorAll<HTMLElement>('[data-projection]'))b.setAttribute('aria-pressed',String(b.dataset.projection===this.camera.mode))
 const preview=this.state==='Preview'
 if(c&&f&&canvas.clientWidth){scene(canvas,c,this.index,this.trace&&!preview,this.camera,this.showOrigins);if(!preview){el('joints').querySelectorAll('output').forEach((o,i)=>o.textContent=f.q[i].toFixed(3)+' '+c.joints[i].unit);el('actuators').querySelectorAll('output').forEach((o,i)=>o.textContent=(f.actuatorForce?.[i]?.toFixed(2)??'—')+' '+(c.actuators?.[i].unit||''))}}
 if(!f&&canvas.width){const g=canvas.getContext('2d');g?.clearRect(0,0,canvas.width,canvas.height)}
 el('scene-empty').hidden=!!(this.file||c);el('scene-note').hidden=!(this.file||c)
 el('scene-note').textContent=this.liveId?'MuJoCo '+(c?.engine||''):preview?'Model preview':c?(c.control==='passive'?'Python capture':'Reference capture')+' · MuJoCo '+c.engine:this.file?this.state:'Select an MJCF model'
 el('time').textContent=f&&!preview?f.t.toFixed(3)+' s':'—';const slider=el<HTMLInputElement>('timeline');slider.max=String(Math.max(0,(c?.frames.length||1)-1));slider.value=String(this.index);slider.style.setProperty('--progress',(this.index/Math.max(1,+slider.max))*100+'%')
 el('state').textContent='Simulation · '+this.state;el('capture-label').textContent=c&&!preview?c.frames.length+' samples':'Local workspace'
 this.paintTransport();this.debug.update(preview?undefined:this.capture,this.index)}
 private paintTransport(){
  const play=el<HTMLButtonElement>('play'),playing=this.state==='Running'||this.replaying
  const pressed=String(playing)
  const label=playing?'Pause':this.clip?'Play clip':this.capture?.control==='passive'?'Play':'Run sim'
  if(play.getAttribute('aria-pressed')!==pressed||play.querySelector('span')?.textContent!==label){
   play.setAttribute('aria-pressed',pressed)
   play.innerHTML=icon(playing?'pause':'play')
   play.append(node('span',label))
  }
  play.title=playing?'Pause simulation':'Play simulation'
  play.disabled=this.locked||!!this.previewRequest||!(this.file||this.capture)
  play.setAttribute('aria-busy',String(this.locked))
  play.dataset.paused=String(!playing&&(this.state==='Paused'||(!this.following&&!!this.capture)))
  for(const id of ['rewind','back','step','latest','timeline'])
   el<HTMLButtonElement|HTMLInputElement>(id).disabled=!this.capture||this.state==='Preview'
  el<HTMLButtonElement>('sim-reset').disabled=!this.liveId||this.capture?.control==='passive'
  el<HTMLButtonElement>('simulation-download').disabled=this.locked||!this.capture?.frames[this.index]
  this.paintClip()
 }
 private mediaOptions(){
  choices('Export simulation media',[
   {label:'Export current frame as JPEG',do:()=>this.saveStill()},
   {label:'Export range as MP4',do:()=>this.beginClip('mp4')},
   {label:'Export range as GIF',do:()=>this.beginClip('gif')},
  ])
 }
 private mediaView():MediaView{
  const capture=this.clip?.capture??this.capture
  if(!capture?.frames[this.index])throw new Error('Open a model or recording first.')
  const canvas=el<HTMLCanvasElement>('scene')
  return {capture:{...capture,frames:capture.frames.slice()},camera:{...this.camera},
   width:canvas.clientWidth,height:canvas.clientHeight,trace:this.trace&&this.state!=='Preview',showOrigins:this.showOrigins}
 }
 private async saveStill(){
  const view=this.mediaView()
  const name=mediaFilename(view.capture,this.file,'jpg')
  download(await exportStill(view,this.index),name)
 }
 private async beginClip(format:ClipFormat){
  if(this.locked||this.exportingClip)return
  if(!this.capture||this.state==='Preview'||this.capture.frames.length<2){
   message('Run the simulation to record a range first.');return
  }
  const generation=this.generation
  await this.stop()
  if(generation!==this.generation||!this.capture||this.capture.frames.length<2||this.state==='Running')return
  this.following=false
  this.clip={format,capture:clipCapture(this.capture),start:0,end:this.capture.frames.length-1}
  this.index=this.clip.start
  this.paint()
 }
 private moveClipEdge(edge:'start'|'end',index:number){
  const clip=this.clip
  if(!clip||this.exportingClip)return
  this.stopReplay()
  if(edge==='start')clip.start=Math.max(0,Math.min(clip.end-1,index))
  else clip.end=Math.min(clip.capture.frames.length-1,Math.max(clip.start+1,index))
  this.index=clip[edge]
  this.paint()
 }
 private bindClipHandles(){
  const track=el('clip-handles')
  let drag:{id:number;edge:'start'|'end';offset:number}|undefined
  // Both handles share a track, so pick the closest one independently of stacking order.
  const position=(x:number,clip:Clip)=>{
   const bounds=track.getBoundingClientRect()
   const ratio=(x-bounds.left-6)/Math.max(1,bounds.width-12)
   return ratio*(clip.capture.frames.length-1)
  }
  track.onpointerdown=event=>{
   const clip=this.clip
   if(!clip||this.exportingClip||event.button!==0||drag)return
   const at=position(event.clientX,clip)
   const edge=at<=(clip.start+clip.end)/2?'start':'end'
   const distance=at-clip[edge]
   const near=Math.abs(distance)*(track.clientWidth-12)/(clip.capture.frames.length-1)<8
   event.preventDefault()
   track.setPointerCapture(event.pointerId)
   drag={id:event.pointerId,edge,offset:near?distance:0}
   if(!near)this.moveClipEdge(edge,Math.round(at))
  }
  track.onpointermove=event=>{
   if(drag?.id===event.pointerId&&this.clip)
    this.moveClipEdge(drag.edge,Math.round(position(event.clientX,this.clip)-drag.offset))
  }
  track.onlostpointercapture=()=>{drag=undefined}
 }
 private cancelClip(){
  this.clip=undefined;this.stopReplay();this.paint()
 }
 private paintClip(){
  const clip=this.clip
  const track=el('clip-handles')
  track.hidden=el('clip-actions').hidden=!clip
  if(!clip)return
  const theme=getComputedStyle(document.documentElement)
  const color=(name:string)=>theme.getPropertyValue('--'+name).trim().toLowerCase()
  const accent=color('accent')
  track.toggleAttribute('data-shared-color',accent===color('text')||accent===color('bg'))
  const frames=clip.capture.frames
  const time=(index:number)=>frames[index].t.toFixed(3)+' s'
  el('clip-times').textContent=time(clip.start)+' – '+time(clip.end)
  for(const edge of ['start','end'] as const){
   const input=el<HTMLInputElement>('clip-'+edge)
   input.max=String(frames.length-1);input.value=String(clip[edge]);input.disabled=this.exportingClip
   input.setAttribute('aria-valuetext',time(clip[edge]))
  }
  el<HTMLButtonElement>('cancel-clip').disabled=this.exportingClip
  const confirm=el<HTMLButtonElement>('confirm-clip')
  confirm.disabled=this.exportingClip
  if(!this.exportingClip)confirm.textContent='Export '+clip.format.toUpperCase()
 }
 private async saveClip(){
  const clip=this.clip
  if(!clip||this.exportingClip)return
  this.stopReplay()
  this.exportingClip=true
  const confirm=el('confirm-clip')
  confirm.textContent='Exporting…'
  this.paint()
  try{
   const name=mediaFilename(clip.capture,this.file,clip.format)
   const blob=await exportClip(this.mediaView(),clip.format,clip.start,clip.end,progress=>{
    confirm.textContent='Exporting '+Math.round(progress*100)+'%'
   })
   download(blob,name)
   if(this.clip===clip)this.clip=undefined
  }finally{this.exportingClip=false;this.paint()}
 }
 exportCsv(){
  choices('Export CSV',[
   ...(this.capture&&this.state!=='Preview'?[{label:'Simulation capture',do:()=>this.exportCapture()}]:[]),
   {label:'CSV for AdvantageScope',do:()=>this.debug.export('csv-advantagescope')},
   {label:'CSV with units',do:()=>this.debug.export('csv')},
  ])
 }
 private exportCapture(){if(!this.capture){message('Run a model first.');return}download(csv(this.capture),this.file.replace(/.*\//,'').replace(/\.xml$/i,'')+'.csv');this.debug.log('Exported AdvantageScope capture')}
}
