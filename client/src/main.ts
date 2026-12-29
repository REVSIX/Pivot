import { planFileRun, selectedController } from './file-run.ts'
import './style.css'
import './serial.css'
import './viam.css'
import {icon} from './icons.ts'
import {api,bridge,button,choices,close,confirmAction,connect,content,dialog,el,fuzzy,message,modal,native,node,pref,promptText,query,readPref,report,run,token,type Action} from './ui.ts'
import {initializeLayout,current,focusEditorLayout,layoutActions,modeActions,setMode,showShell,sidebar,type Mode} from './layout.ts'
import {installSimulationFullscreen} from './simulation-fullscreen.ts'
import {Instrument} from './instrument.ts'
import {Appearance} from './appearance.ts'
import {Explorer} from './explorer.ts'
import {openPlatformIO} from './platformio.ts'
import {ViamView} from './viam.ts'
import type {PlatformRun} from '../../shared/platformio.ts'
import type {Project} from './model.ts'
import type {Session} from './editor.ts'
const isPython=(file:string)=>/\.py$/i.test(file)
const instrument=new Instrument()
const viam=new ViamView({
 changed:connection=>instrument.debug.robot(connection),
 log:entry=>instrument.debug.robotLog(entry),
 view:()=>{if(current!=='split')setMode('debug');instrument.debug.show('traces')},
})
type WorkbenchEditor=Pick<Session,'focus'|'theme'|'close'|'moved'|'runFile'>&{
 open:(file:string)=>void|Promise<void>;hasDraft?:()=>boolean
}
const editorProfiles={
 pivot:'Pivot · bundled LazyVim',
 user:'Personal · installed Neovim configuration',
 visual:'Visual Editor (Prototype)',
}
type EditorProfile=keyof typeof editorProfiles
function activeProfile():EditorProfile{
 const saved=readPref<EditorProfile>('profile','pivot')
 return Object.hasOwn(editorProfiles,saved)?saved:'pivot'
}
let project:Project|undefined,explorer:Explorer|undefined,editor:WorkbenchEditor|undefined
let selected='',epoch=0,refreshTimer=0,editorLoading=false,shellSequence=0,activeShell=0
type Shell={id:number;label:string;host:HTMLElement;session?:Session;ended:boolean;runFile?:string;embedded?:string;controller?:boolean;platform?:PlatformRun;finished?:Promise<void>}
const shells:Shell[]=[]
let editorThemeTimer=0
let refreshPaletteCatalog=()=>{}
const appearance=new Appearance((colors,preview)=>{
 clearTimeout(editorThemeTimer)
 const session=editor
 session?.theme(preview?undefined:colors)
 if(preview&&session)editorThemeTimer=window.setTimeout(()=>{if(editor===session)session.theme(colors)},150)
 shells.forEach(s=>s.session?.theme())
 instrument.paint()
})
function shellTabs(){const bar=el('shell-tabs');bar.replaceChildren();for(const sh of shells){const b=button(sh.label,()=>activateShell(sh.id),sh.id===activeShell?'active':'');bar.append(b);sh.host.hidden=sh.id!==activeShell};if(!shells.length){const note=node('div','','shell-placeholder');note.append(button('Open terminal',()=>newShell(),'plain-action'));el('shell-hosts').replaceChildren(note)}el<HTMLButtonElement>('close-shell').disabled=!shells.length}
function activateShell(id:number){activeShell=id;shellTabs();shells.find(x=>x.id===id)?.session?.focus()}
async function newShell({task,shell='native',focus=true,runFile,embedded,controller,args,platform}:{
 task?:string;shell?:'native'|'wsl';focus?:boolean;runFile?:string;embedded?:string;controller?:boolean;args?:string;platform?:PlatformRun
}={}){
 if(!project)return
 const gen=epoch,folder=project.folder,{launch}=await import('./editor.ts');if(gen!==epoch)return
 if(runFile)for(const entry of shells.filter(s=>s.runFile&&s.ended))removeShell(entry.id)
 if(platform)for(const entry of shells.filter(s=>s.platform&&s.ended))removeShell(entry.id)
 if(shells.length>=4){message('Close a terminal before opening another.');return}
 if(embedded)instrument.prepareEmbedded(embedded)
 if(focus)showShell()
 const id=++shellSequence,host=node('div','','shell-instance'),screen=node('div','','shell-screen')
 const label=platform?(`PlatformIO ${platform.pio}`+(platform.environment?' · '+platform.environment:'')):
  runFile?(controller?'Controller · ':'Run · ')+runFile.split('/').at(-1):task?task.split(':').at(-1)!:shell==='wsl'?'WSL':'Shell '+id
 host.append(screen)
 el('shell-hosts').querySelector('.shell-placeholder')?.remove();el('shell-hosts').append(host)
 let finish:()=>void=()=>{}
 const finished=platform?new Promise<void>(resolve=>{finish=resolve}):undefined
 const sh:Shell={id,label,host,ended:false,runFile,embedded,controller,platform,finished};shells.push(sh);activeShell=id;shellTabs()
 if(platform)platformChanged()
 sh.session=launch(screen,token,folder,'terminal',{shell,task,runFile,embedded,controller:controller?'1':undefined,args,...platform},(reason,code)=>{
  sh.ended=true
  finish()
  host.append(node('p',reason,'shell-exit'))
  if(embedded)void instrument.finishEmbedded(embedded)
  if(platform&&gen===epoch){
   platformChanged()
   if(platform.pio==='upload'&&code===1000)
    host.append(button('Open serial monitor',()=>showPlatformIO(true),'shell-followup'))
  }
  instrument.debug.log(label+' · '+reason)
  if(gen===epoch)refreshSoon()
 },()=>{if(focus&&gen===epoch&&activeShell===id&&host.getClientRects().length&&!dialog.open)sh.session?.focus()})
 return sh
}
function removeShell(id:number){const i=shells.findIndex(s=>s.id===id);if(i<0)return;const sh=shells.splice(i,1)[0];sh.session?.close();if(sh.embedded)void instrument.finishEmbedded(sh.embedded);sh.host.remove();activeShell=shells.at(-1)?.id||0;shellTabs();if(sh.platform)platformChanged()}
function closeShell(){const sh=shells.find(s=>s.id===activeShell);if(!sh)return;if(sh.ended){removeShell(sh.id);return}confirmAction('Close terminal','End '+sh.label+' and any process running in it?','Close terminal',()=>removeShell(sh.id))}

const activePlatform=()=>shells.find(sh=>sh.platform&&!sh.ended)
let platformStarting=false
function platformChanged(){
 const sh=activePlatform()
 el('platformio').dataset.active=String(!!sh)
 instrument.debug.serialMonitor(sh?.platform?.pio==='monitor')
 content.querySelector('.platformio-panel')?.dispatchEvent(new Event('platformio-change'))
}
function showSerial(){
 setMode('debug')
 instrument.debug.show('serial')
}
async function disconnectMonitor(){
 const sh=activePlatform()
 if(sh?.platform?.pio!=='monitor')return
 sh.session?.disconnectMonitor()
 let timeout=0
 try{
  await Promise.race([sh.finished,new Promise<never>((_,reject)=>{
   timeout=window.setTimeout(()=>reject(new Error('Serial monitor is still stopping. Retry after the terminal exits.')),5000)
  })])
 }finally{clearTimeout(timeout)}
}
function showPlatformIO(preferMonitor=false){
 if(!project)return
 const gen=epoch
 return openPlatformIO(project.folder,{
  active:()=>{const sh=activePlatform();return sh?{name:sh.label,monitor:sh.platform?.pio==='monitor'}:undefined},
  disconnect:disconnectMonitor,
  view:showSerial,
  terminal:()=>{const sh=activePlatform();if(sh){showShell();activateShell(sh.id)}},
  launch:async platform=>{
   if(gen!==epoch||activePlatform()||platformStarting)return
   platformStarting=true
   try {
    const monitor=platform.pio==='monitor'
    if(await newShell({platform,focus:!monitor})&&monitor)showSerial()
   }finally{platformStarting=false}
  },
 },preferMonitor)
}
instrument.debug.onSerialConnect=()=>run(()=>showPlatformIO(true))
function refreshSoon(){clearTimeout(refreshTimer);refreshTimer=window.setTimeout(()=>{if(explorer)run(()=>explorer!.refresh())},650)}
function showSelected(){explorer?.select(selected);updateRunButton()}
function rememberFile(file:string){
 if(!project)return
 selected=file
 pref('file.'+project.folder,file)
 showSelected()
}
function fileMoved(from:string,to:string){
 if(!project)return
 editor?.moved(from,to)
 if(selected===from||selected.startsWith(from+'/')){
  selected=to+selected.slice(from.length)
  pref('file.'+project.folder,selected)
  showSelected()
 }
 instrument.modelMoved(from,to)
}
function focusEditor(){focusEditorLayout();if(editor)editor.focus();else return startEditor(selected||undefined)}
function focusTerminal(){
 const live=shells.filter(s=>!s.ended)
 if(!live.length){message('No open terminal. Use New terminal to start one.');return}
 const focus=(id:number)=>{showShell();activateShell(id)}
 if(live.length===1){focus(live[0].id);return}
 choices('Open existing terminal',live.map(s=>({label:s.label,key:s.id===activeShell?'Active':'',do:()=>focus(s.id)})))
}
function showSidebar(view:'explorer'|'git',force=false){
 const workbench=el('workbench'),same=workbench.dataset.sidebar===view
 const maximized=workbench.dataset.max==='code-pane'
 if(maximized)setMode(current)
 workbench.dataset.sidebar=view
 for(const name of ['explorer','git'])el('rail-'+name).classList.toggle('active',name===view)
 sidebar(force||!same||maximized)
}
let readingRunFile=false
async function runCurrentFile(embeddedArgs?:string[]){
 const session=editor
 if(!session){message('Open a file in the editor first.');return}
 if(readingRunFile)return
 readingRunFile=true
 try{
  const runFile=await session.runFile()
  if(editor!==session)return
  if(embeddedArgs&&!isPython(runFile)){message('Open a Python script to run in the embedded viewer.');return}
  const decision=planFileRun(shells,runFile,embeddedArgs!==undefined)
  if(decision.kind==='duplicate'){showShell();activateShell(decision.id);message('This file is already running.');return}
  if(decision.kind==='blocked'){message('The first file run owns the viewer. Stop it before opening another embedded viewer.');return}
  await newShell({
   runFile,focus:current==='code'||current==='split',
   controller:decision.kind==='controller',
   ...(decision.kind==='first'&&isPython(runFile)?{embedded:crypto.randomUUID(),args:JSON.stringify(embeddedArgs??[])}:{}),
  })
 }finally{readingRunFile=false}
}
async function stopRun(){
 const controller=selectedController(shells,activeShell)
 if(controller){if(!controller.ended&&controller.session)controller.session.interrupt();else message('The selected controller is not running.');return}
 const terminal=shells.find(shell=>shell.embedded&&!shell.ended)
  ??shells.find(shell=>shell.id===activeShell&&!shell.ended)
 const simulation=instrument.stop()
 if(terminal?.session)terminal.session.interrupt()
 if(!await simulation&&!terminal?.session)message('No active simulation or selected terminal.')
}
async function startEditor(file?:string){
 if(!project)return
 if(editor){if(file)await editor.open(file);return}
 if(editorLoading)return
 const gen=epoch,folder=project.folder,profile=activeProfile()
 editorLoading=true
 el('editor-kind').textContent=profile==='visual'?'Visual Editor (Prototype)':'LazyVim'
 el('editor-message').textContent=profile==='visual'?'Starting visual editor…':'Starting LazyVim…'
 try{
 if(profile==='visual'){
  const {mountVisualEditor}=await import('./visual-editor.ts')
  if(gen!==epoch)return
  editor=mountVisualEditor(el('editor-screen'),folder,rememberFile,refreshSoon)
  el('editor-message').textContent=''
  if(file)await editor.open(file)
  return
 }
 const {launch}=await import('./editor.ts');if(gen!==epoch)return
 editor=launch(el('editor-screen'),token,folder,'editor',{file,profile},reason=>{if(gen!==epoch)return;editor=undefined;el('editor-screen').replaceChildren();el('editor-message').replaceChildren(node('p',reason,'hint'),button('Reconnect editor',()=>startEditor(selected),'plain-action'));instrument.debug.log(reason);refreshSoon()},
 ()=>{if(gen!==epoch)return;el('editor-message').textContent='';if(selected&&selected!==file)editor?.open(selected);editor?.theme(appearance.selected.colors);if((current==='code'||current==='split')&&!dialog.open&&!(document.activeElement?.closest('#term-pane')))editor?.focus()})
 }catch(e){if(gen===epoch){if(!editor)el('editor-message').textContent='Editor unavailable.';report(e)}}finally{if(gen===epoch)editorLoading=false}}
async function openFile(file:string){
 if(!project)return
 if(activeProfile()!=='visual')rememberFile(file)
 if(current!=='code'&&current!=='split')setMode('code')
 await startEditor(file)
}
let explorerOpen=0
async function openExplorerFile(file:string){
 const request=++explorerOpen,workspace=project
 if(!workspace)return
 if(current!=='simulation')return openFile(file)
 if(/\.xml$/i.test(file)){
  const {text}=await api<{text:string}>(query('file',{folder:workspace.folder,path:file}))
  if(request!==explorerOpen||workspace!==project||current!=='simulation')return
  const root=new DOMParser().parseFromString(text,'application/xml').documentElement
  if(root.tagName==='mujoco'){explorer?.select(file);await instrument.model(file);return}
 }
 choices(file,[{label:'Open in Editor',do:()=>openFile(file)}])
}
async function switchProject(folder:string){
 if(project?.folder===folder){close();return}
 if(editor||shells.some(s=>!s.ended)){
  const explanation=editor?.hasDraft?.()?'Switching discards unsaved visual editor changes and ends this project’s terminals and simulation.':'Save open buffers first. Switching ends the editor, terminals, and simulation for this project.'
  confirmAction('Switch project',explanation,'Switch project',()=>loadProject(folder));return
 }
 await loadProject(folder)
}
async function loadProject(folder:string){
 const next=await api<Project>(query('project',{folder}))
 if(project)close()
 epoch++;const gen=epoch;explorer?.dispose()
 editor?.close();editor=undefined;editorLoading=false;el('editor-screen').replaceChildren();el('editor-message').textContent='';while(shells.length)removeShell(shells[0].id);shellSequence=0
 project=next;pref('folder',folder);el('project-name').querySelector('span')!.textContent=folder==='.'?next.rootName:folder.split('/').at(-1)!
 explorer=new Explorer(next,f=>run(()=>openExplorerFile(f)),switchProject,id=>run(()=>newShell({task:id})),(from,to)=>{if(gen===epoch)fileMoved(from,to)},f=>run(()=>openFile(f)))
 await Promise.all([explorer.refresh(),instrument.setProject(next)])
 if(gen!==epoch)return
 viam.setProject(folder)
 selected=readPref('file.'+folder,'')
 if(selected){try{await api('file?'+new URLSearchParams({folder,path:selected}))}catch{selected=''}}
 if(gen!==epoch)return
 selected=selected||next.files.find(f=>f==='controller.py')||next.files.find(f=>/\.(py|ts|xml|md|lua|js)$/i.test(f))||''
 showSelected();instrument.debug.log('Project ready · '+(next.git?.branch||'local'))
 await Promise.all([startEditor(selected||undefined),newShell({focus:false})]);instrument.paint()
}
async function browse(folder=project?.folder||'.'){
 modal('Open project folder');const p=await api<Project>(query('project',{folder}));if(!dialog.open||el('dialog-title').textContent!=='Open project folder')return;content.replaceChildren(node('p',p.rootName+' / '+(folder==='.'?'':folder),'hint'))
 content.append(button('Open this folder',()=>switchProject(folder),'choice selected'))
 if(native)content.append(button('Browse computer…',()=>{close();confirmAction('Open another workspace','Save open buffers before changing the desktop workspace root.','Choose folder',()=>bridge('open-folder'))}))
 if(folder!=='.')content.append(button('↑ Parent folder',()=>browse(folder.split('/').slice(0,-1).join('/')||'.')))
 p.folders.forEach(f=>content.append(button(f+' /',()=>browse(folder==='.'?f:folder+'/'+f))))
}
function openThemes(){
 const refresh=choices('Themes',appearance.themeActions(),'Filter themes…',{
  previewOnFilter:false,resetPreview:()=>appearance.resetPreview(),initialSelection:action=>action.key==='Active',
 })
 refreshPaletteCatalog=()=>refresh(appearance.themeActions())
 if(token)void appearance.loadCatalog().then(refreshPaletteCatalog)
}
function settings(){choices('Workspace settings',[{label:'Themes',do:openThemes},{label:'Create custom palette',do:()=>appearance.customize()},...appearance.translucencyActions(),{label:'Workspace background',do:()=>appearance.background()},{label:'Editor profile · '+editorProfiles[activeProfile()],do:profileMenu},{label:'Music dock',do:music}])}
function profileMenu(){
 choices('Editor profile',(Object.keys(editorProfiles) as EditorProfile[]).map(profile=>({
  label:editorProfiles[profile],key:profile===activeProfile()?'Active':undefined,do:()=>{
   if(profile===activeProfile())return
   if(editorLoading){message('Wait for the editor to finish opening.');return}
   if(editor?.hasDraft?.()){message('Save or reload your visual editor file before switching editors.');return}
   const detail=profile==='visual'
    ?'LazyVim can be frustrating while you learn the controls. The visual editor is an early prototype for trying small edits. Use LazyVim for project work that needs reliable file handling and language tools. Save any open files before switching.'
    :profile==='user'?'Save open files first. This profile loads your installed Neovim configuration.':'Save open files before switching to bundled LazyVim.'
   confirmAction(editorProfiles[profile],detail,profile==='visual'?'Try prototype':'Use profile',async()=>{
    pref('profile',profile);editor?.close();editor=undefined;el('editor-screen').replaceChildren()
    if(current!=='code'&&current!=='split')setMode('code')
    await startEditor(selected||undefined)
   })
  }
 })))
}
function music(){const host=el('spotify-frame')
 if(host.children.length){host.replaceChildren();host.hidden=true;el('music-caption').textContent='Open player';return}
 promptText('Spotify player','Spotify track, playlist, album, or episode URL',readPref('spotify',''),value=>{
 const u=new URL(value),match=/^\/(?:intl-[a-z]+\/)?(track|playlist|album|episode)\/([A-Za-z0-9]{22})\/?$/.exec(u.pathname)
 if(u.origin!=='https://open.spotify.com'||!match)throw Error('Use an open.spotify.com track, playlist, album, or episode link.')
 const frame=node('iframe');frame.title='Spotify player';frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';frame.src='https://open.spotify.com/embed/'+match[1]+'/'+match[2]+'?theme=0';host.replaceChildren(frame);host.hidden=false;pref('spotify',u.href);el('music-caption').textContent='Close player'})}
async function openWindow(){
 const {launch}=await api<{launch:string}>('session/launch',{})
 window.open('/#launch='+launch,'_blank','noopener')
}
function palette(){
 const actions:Action[]=[
  ...modeActions,...layoutActions,...(explorer?.gitActions()||[]),
  {label:'Open project folder',do:()=>browse()},
  {label:'Find file in project',do:()=>explorer?.find()},
  {label:'New File · Create file',do:()=>explorer?.create('file')},
  {label:'New Folder · New Directory',do:()=>explorer?.create('directory')},
  {label:'File operations · create, rename, delete, reveal',do:()=>explorer?.files()},
  {label:'Clone Git repository',do:()=>explorer?.clone()},
  {label:'Git branches and remote operations',do:()=>explorer?.gitMenu()},
  {label:'Refresh explorer and Git status',do:()=>explorer?.refresh()},
  {label:'Run current file',do:runCurrentFile},
  {label:'Run in Embedded Viewer',do:()=>runCurrentFile([])},
  {label:'Run in Embedded Viewer with arguments',do:()=>promptText('Run in Embedded Viewer','Script arguments as a JSON array of strings','[]',input=>{
   const args:unknown=JSON.parse(input)
   if(!Array.isArray(args)||args.some(arg=>typeof arg!=='string'))throw new Error('Enter a JSON array of strings, e.g. ["--steps","500"].')
   return runCurrentFile(args)
  })},
  {label:'Stop simulation and send Ctrl+C to terminal',do:stopRun},
  {label:'New terminal',do:()=>newShell()},
  {label:'PlatformIO · Build, upload and monitor',do:()=>showPlatformIO()},
  {label:'Serial Monitor',do:()=>showPlatformIO(true)},
  {label:'View serial telemetry',do:showSerial},
  {label:'Viam · Connect to a robot',do:()=>viam.open()},
  {label:'Viam · Disconnect robot',do:()=>viam.disconnect()},
  {label:'Close terminal',do:closeShell},
  {label:'Focus LazyVim fullscreen',do:focusEditor},
  {label:'Open existing terminal',do:focusTerminal},
  {label:'Show source control sidebar',do:()=>showSidebar('git',true)},
  {label:'Select MJCF model',do:()=>instrument.models()},
  {label:'Run simulation from MJCF model',do:()=>{if(current!=='simulation'&&current!=='split')setMode('simulation');return instrument.runModel()}},
  {label:'Pause simulation',do:()=>instrument.act('pause')},
  {label:'Step simulation',do:()=>instrument.act('step')},
  {label:'Reset simulation',do:()=>instrument.act('reset')},
  {label:'Export CSV',do:()=>instrument.exportCsv()},
  {label:'Export telemetry as MCAP',do:()=>instrument.debug.export('mcap')},
  {label:'Select debug channels',do:()=>instrument.debug.channelsDialog()},
  {label:'Themes',do:openThemes},
  {label:'Create custom palette',do:()=>appearance.customize()},
  ...appearance.translucencyActions(),
  {label:'Workspace background',do:()=>appearance.background()},
  {label:'Fidgetbox',do:async()=>{const {fidgetbox}=await import('./fidgetbox.ts');fidgetbox()}},
  {label:'Spotify player',do:music},
  {label:'Editor profile',do:profileMenu}
 ]
 if(!native)actions.push({label:'Open another window',do:openWindow})
 if(explorer?.wsl)actions.push({label:'New WSL terminal',do:()=>newShell({shell:'wsl'})})
 for(const t of explorer?.tasks||[])actions.push({label:'Task · '+t.label,do:()=>explorer?.runTask(t.id)})
 choices('Command palette',actions,'Type a command…',{
  score:(action,value)=>{
   const query=value.trim().toLowerCase()
   const format=query.match(/\b(?:csv|mcap)\b/)?.[0]
   if(format&&!action.label.toLowerCase().includes(format))return -1
   return fuzzy(action.label,query)
  },
 })
}
for(const i of document.querySelectorAll<HTMLElement>('[data-icon]'))i.innerHTML=icon(i.dataset.icon!)
el('window-controls').hidden=!native
for(const b of document.querySelectorAll<HTMLButtonElement>('[data-window]'))b.onclick=()=>{
 if(b.dataset.window==='close'&&editor?.hasDraft?.()){
  confirmAction('Close Pivot','Closing discards unsaved visual editor changes.','Discard and close',()=>bridge('close'))
  return
 }
 bridge(b.dataset.window!)
}
const drag=document.querySelector<HTMLElement>('.title-drag')!;drag.onpointerdown=e=>{if(e.button===0&&native)bridge('drag')};drag.ondblclick=()=>bridge('maximize')
el('settings').onclick=settings;el('palette').onclick=()=>palette();el('music').onclick=music;el('dismiss').onclick=close
el('project-name').onclick=()=>run(()=>browse());el('branch').onclick=()=>explorer?.gitMenu();el('git-menu').onclick=()=>explorer?.gitMenu();el('new-file').onclick=()=>explorer?.files();el('refresh').onclick=()=>run(()=>explorer?.refresh())
el('new-shell').onclick=()=>run(()=>newShell());el('close-shell').onclick=closeShell
el('platformio').onclick=()=>run(()=>showPlatformIO())
const runFileFromToolbar=()=>current!=='simulation'||isPython(selected)
function updateRunButton(){
 const control=el('run'),label=runFileFromToolbar()?'Run file':'Run model'
 control.title=label;control.setAttribute('aria-label',label);control.querySelector('span')!.textContent=label
}
el('run').onclick=()=>run(()=>runFileFromToolbar()?runCurrentFile():instrument.runModel());el('stop').onclick=()=>run(stopRun)
el('rail-explorer').classList.add('active');el('rail-explorer').onclick=()=>showSidebar('explorer');el('rail-search').onclick=()=>run(()=>explorer?.find());el('rail-git').onclick=()=>showSidebar('git');el('rail-debug').onclick=()=>setMode('debug');el('rail-run').onclick=()=>choices('Project tasks',(explorer?.tasks||[]).map(t=>({label:t.label,do:()=>explorer?.runTask(t.id)})))
document.addEventListener('keydown',e=>{
 if(e.ctrlKey&&e.shiftKey&&e.code==='KeyP'){e.preventDefault();e.stopImmediatePropagation();if(dialog.open)close();else palette();return}
 if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&/^Digit[1-4]$/.test(e.code)&&!dialog.open){e.preventDefault();e.stopImmediatePropagation();setMode((['code','debug','simulation','split'] as Mode[])[Number(e.code.slice(-1))-1]);return}
 if(e.key==='Enter'&&(e.target as HTMLElement).closest('#code-pane,#term-pane'))refreshSoon()
},true)
window.addEventListener('focus',refreshSoon)
document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshSoon();instrument.paint()}})
document.addEventListener('contextmenu',event=>event.preventDefault())
// Opening a new link in this tab changes only the fragment, which doesn't load the page.
window.addEventListener('hashchange',()=>{if(location.hash.startsWith('#launch='))location.reload()})
async function boot(){installSimulationFullscreen();initializeLayout(()=>{
 updateRunButton()
 instrument.paint()
 });appearance.apply()
 const session=await connect()
 if(!session){
  modal('Pivot needs a new link')
  content.append(node('p',native?'This window lost its access. Close Pivot and open it again.':'Each link that Pivot prints opens one window, once. Restart Pivot in its terminal and open the new link. If Pivot is open in another tab, use “Open another window” in its command palette.','hint'))
  return
 }
 instrument.sessionToken=token
 void appearance.loadCatalog().then(()=>refreshPaletteCatalog())
 const saved=readPref('folder',session.initial);try{await loadProject(saved)}catch(e){if(saved===session.initial)throw e;await loadProject(session.initial)}}
void boot().catch(report)
