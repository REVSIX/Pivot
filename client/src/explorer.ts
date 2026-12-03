import {api,button,choices,close,confirmAction,content,dialog,el,fuzzy,glyph,message,modal,node,pref,promptText,query,readPref,run,type Action} from './ui.ts'
import {fileIcon} from './icons.ts'
import {diffView} from './diff.ts'
import type {Project} from './model.ts'
type Entry={name:string;path:string;kind:'file'|'directory'}
const parentFolder=(path:string)=>path.includes('/')?path.slice(0,path.lastIndexOf('/')):'.'
const inFolder=(folder:string,name:string)=>folder==='.'?name:folder+'/'+name
function entryName(name:string){
 if(name==='.'||name==='..'||/[<>:"/\\|?*]/.test(name))throw new Error('Enter a file or folder name without slashes or special characters.')
 return name
}
type Change={path:string;index:string;worktree:string}
type Git={available:boolean;branch:string;changes:Change[];branches:string[];remote:boolean;topLevel:boolean}
type Task={id:string;label:string;command:string}
export class Explorer{
 project:Project;selected='';expanded:Set<string>;git?:Git;tasks:Task[]=[];wsl=false;revision=0
 private dragged=''
 private target:Entry|undefined
 private menu:HTMLElement|undefined
 constructor(project:Project,readonly openFile:(file:string)=>void,readonly openProject:(folder:string)=>Promise<void>,readonly task:(id:string)=>void,readonly onMove:(from:string,to:string)=>void,readonly openInEditor=openFile){this.project=project;this.expanded=new Set(readPref<string[]>('tree.'+project.folder,['.','src','models']))}
 async refresh(){
  const rev=++this.revision,folder=this.project.folder
  const [git,tools]=await Promise.all([api<Git>(query('git',{folder})),api<{tasks:Task[];wsl:boolean}>(query('tasks',{folder}))])
  if(rev!==this.revision)return;this.git=git;this.tasks=tools.tasks;this.wsl=tools.wsl;this.source();this.taskList();await this.tree()
 }
 dispose(){this.revision++;this.menu?.hidePopover()}
 async tree(){
  const rev=++this.revision, out=document.createDocumentFragment(),folder=this.project.folder
  const expand=async(dir:string,depth:number)=>{
   const {entries,truncated}=await api<{entries:Entry[];truncated:boolean}>(query('tree',{folder,path:dir}))
   if(rev!==this.revision)return
   for(const entry of entries){
    const isDir=entry.kind==='directory',b=this.row(entry,()=>isDir?this.toggle(entry.path):this.openFile(entry.path));b.style.paddingLeft=(8+depth*12)+'px'
    b.append(isDir?glyph('arrow','arrow'+(this.expanded.has(entry.path)?' open':'')):node('span','','arrow'),glyph(isDir?'folder':fileIcon(entry.name),isDir?'dir-icon':'file-icon'),node('span',entry.name,'name'))
    const change=this.git?.changes.find(c=>c.path===entry.path);if(change)b.append(node('span',mark(change),'git-mark'+(mark(change)==='U' || mark(change)==='A'?' add':'')))
    b.draggable=true
    b.ondragstart=e=>{if(!e.dataTransfer)return;this.dragged=entry.path;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',entry.path)}
    b.ondragend=()=>{this.dragged=''}
    if(isDir)this.dropTarget(b,entry.path)
    out.append(b)
    if(isDir&&this.expanded.has(entry.path))await expand(entry.path,depth+1)
   }
   if(truncated)out.append(node('p','Directory listing limited.','hint'))
  }
  const rootLabel=this.rootLabel
  const root=this.row({name:rootLabel,path:'.',kind:'directory'},()=>this.toggle('.'));root.append(glyph('arrow','arrow'+(this.expanded.has('.')?' open':'')),glyph('folder','dir-icon'),node('strong',rootLabel,'name'));this.dropTarget(root,'.');out.append(root)
  if(this.expanded.has('.'))await expand('.',1)
  if(rev===this.revision){
   const focused=(document.activeElement as HTMLElement|null)?.dataset.file
   el('tree').replaceChildren(out)
   this.paintSelection()
   if(focused!==undefined)this.rows().find(row=>row.dataset.file===focused)?.focus({preventScroll:true})
  }
 }
 private row(entry:Entry,activate:()=>unknown){
  const row=button('',()=>{this.choose(entry);return activate()},'tree-row')
  row.dataset.file=entry.path
  row.dataset.kind=entry.kind
  row.title=entry.path
  row.setAttribute('aria-haspopup','menu')
  if(entry.kind==='directory')row.setAttribute('aria-expanded',String(this.expanded.has(entry.path)))
  row.oncontextmenu=event=>{event.preventDefault();this.openMenu(row,entry,event.clientX,event.clientY)}
  row.onkeydown=event=>{
   if(event.key!=='ContextMenu'&&!(event.key==='F10'&&event.shiftKey))return
   event.preventDefault()
   const bounds=row.getBoundingClientRect()
   this.openMenu(row,entry,bounds.left+12,bounds.bottom)
  }
  return row
 }
 private rows(){return Array.from(el('tree').querySelectorAll<HTMLButtonElement>('[data-file]'))}
 private get rootLabel(){return this.project.folder==='.'?this.project.rootName:this.project.folder.split('/').at(-1)!}
 private choose(entry:Entry){this.target=entry;this.paintSelection()}
 private get destination(){return !this.target?'.':this.target.kind==='directory'?this.target.path:parentFolder(this.target.path)}
 private paintSelection(){
  for(const row of this.rows()){
   row.classList.toggle('active',row.dataset.file===this.selected&&row.dataset.kind==='file')
   row.classList.toggle('tree-target',row.dataset.file===this.target?.path)
   const active=row.dataset.kind==='directory'&&row.dataset.file===this.destination
   row.classList.toggle('active-folder',active&&!!this.target)
   if(active)row.setAttribute('aria-current','location');else row.removeAttribute('aria-current')
  }
 }
 private openMenu(row:HTMLButtonElement,entry:Entry,x:number,y:number){
  this.menu?.hidePopover()
  row.focus({preventScroll:true})
  this.choose(entry)
  const menu=node('div','','explorer-menu')
  menu.popover='auto'
  menu.setAttribute('role','menu')
  menu.setAttribute('aria-label','Actions for '+entry.name)
  const buttons=this.fileActions(entry).map(action=>{
   const item=button(action.label,()=>{menu.hidePopover();return action.do()},'explorer-action')
   item.setAttribute('role','menuitem');item.tabIndex=-1
   return item
  })
  menu.append(...buttons)
  menu.onkeydown=event=>{
   const index=buttons.indexOf(document.activeElement as HTMLButtonElement)
   const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:
    event.key==='ArrowDown'?(index+1)%buttons.length:event.key==='ArrowUp'?(index+buttons.length-1)%buttons.length:-1
   if(next>=0){event.preventDefault();buttons[next]?.focus()}
  }
  menu.addEventListener('toggle',()=>{
   if(menu.matches(':popover-open'))return
   menu.remove()
   if(this.menu===menu)this.menu=undefined
  })
  document.body.append(menu)
  this.menu=menu
  menu.showPopover()
  menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-4))+'px'
  menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-4))+'px'
  buttons[0]?.focus()
 }
 private dropTarget(row:HTMLButtonElement,dir:string){
  const target=(from:string)=>dir==='.'?from.split('/').at(-1)!:dir+'/'+from.split('/').at(-1)!
  const canDrop=()=>this.dragged&&this.dragged!==dir&&!dir.startsWith(this.dragged+'/')&&target(this.dragged)!==this.dragged
  row.ondragover=e=>{if(!e.dataTransfer||!canDrop())return;e.preventDefault();e.dataTransfer.dropEffect='move';row.classList.add('drop-target')}
  row.ondragleave=()=>row.classList.remove('drop-target')
  row.ondrop=e=>{
   row.classList.remove('drop-target')
   if(!canDrop())return
   e.preventDefault()
   const from=this.dragged,to=target(from)
   this.dragged=''
   run(()=>this.move(from,to,dir))
  }
 }
 private async move(from:string,to:string,expand?:string){
  await api('file',{action:'rename',path:from,to,folder:this.project.folder})
  for(const path of [...this.expanded]){
   if(path===from||path.startsWith(from+'/')){this.expanded.delete(path);this.expanded.add(to+path.slice(from.length))}
  }
  if(expand)this.expanded.add(expand)
  if(this.target&&(this.target.path===from||this.target.path.startsWith(from+'/'))){
   const path=to+this.target.path.slice(from.length)
   this.target={...this.target,path,name:path.split('/').at(-1)!}
  }
  pref('tree.'+this.project.folder,[...this.expanded])
  this.onMove(from,to)
  await this.refresh()
  message('Moved to '+to)
 }
 async toggle(path:string){if(this.expanded.has(path))this.expanded.delete(path);else this.expanded.add(path);pref('tree.'+this.project.folder,[...this.expanded]);await this.tree()}
 select(file:string){this.selected=file;this.paintSelection()}
 create(kind:Entry['kind'],folder=this.destination){
  const isFile=kind==='file',label=isFile?'New File':'New Folder'
  const destination=folder==='.'?this.rootLabel:folder
  promptText(label,(isFile?'File':'Folder')+' name in '+destination,'',async name=>{
   const path=inFolder(folder,entryName(name))
   await api('file',{action:isFile?'create':'mkdir',path,folder:this.project.folder})
   for(let current=folder;current!=='.';current=parentFolder(current))this.expanded.add(current)
   this.expanded.add('.')
   pref('tree.'+this.project.folder,[...this.expanded])
   await this.refresh()
   this.rows().find(row=>row.dataset.file===path)?.scrollIntoView({block:'nearest'})
   if(isFile)this.openInEditor(path)
  })
 }
 private fileActions(entry:Entry):Action[]{
  const path=entry.path,parent=parentFolder(path),isDir=entry.kind==='directory'
  const actions:Action[]=isDir?[
   {label:'New File',do:()=>this.create('file',path)},
   {label:'New Folder',do:()=>this.create('directory',path)},
  ]:[{label:'Open',do:()=>this.openInEditor(path)}]
  if(path!=='.')actions.push(
   {label:'Rename',do:()=>promptText('Rename '+entry.name,'New name',entry.name,name=>{
    if(name!==entry.name)return this.move(path,inFolder(parent,entryName(name)),parent)
   })},
   {label:'Move',do:()=>promptText('Move '+entry.name,'Destination folder relative to the project',parent,folder=>{
    if(folder!==parent)return this.move(path,inFolder(folder,entry.name),folder)
   })},
   {label:'Copy Relative Path',do:async()=>{await navigator.clipboard.writeText(path);message('Copied '+path)}},
   {label:'Reveal on Disk',do:()=>api('file',{action:'reveal',path,folder:this.project.folder})},
   {label:'Delete',do:()=>confirmAction('Delete '+entry.name,
    'Permanently remove '+path+' from disk?'+(isDir?' The folder must be empty.':''),'Delete',async()=>{
     await api('file',{action:'delete',path,confirm:path,folder:this.project.folder})
     if(this.target?.path===path)this.target={name:parent,path:parent,kind:'directory'}
     this.expanded.delete(path)
     pref('tree.'+this.project.folder,[...this.expanded])
     await this.refresh()
    })},
  )
  return actions
 }
 files(){
  const entry=this.target??{name:this.rootLabel,path:'.',kind:'directory'}
  const actions=this.fileActions(entry)
  if(entry.kind==='file')actions.unshift({label:'New File',do:()=>this.create('file')},{label:'New Folder',do:()=>this.create('directory')})
  choices('File operations · '+entry.name,actions)
 }
 async find(){
  modal('Find file');const input=node('input','','query');input.placeholder='Filter paths in this project';input.setAttribute('aria-label','Find file');const list=node('div');content.append(input,list);input.focus()
  const pending=['.'],paths:string[]=[];let active=0,items:string[]=[]
  const draw=()=>{items=paths.map(path=>({path,s:fuzzy(path,input.value)})).filter(x=>x.s>=0).sort((a,b)=>b.s-a.s).slice(0,80).map(x=>x.path);active=Math.min(active,Math.max(0,items.length-1));list.replaceChildren(...items.map((p,i)=>button(p,()=>{close();this.openFile(p)},'choice'+(i===active?' selected':''))))}
  input.oninput=()=>{active=0;draw()};input.onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();active=Math.max(0,Math.min(items.length-1,active+(e.key==='ArrowDown'?1:-1)));draw();list.children[active]?.scrollIntoView({block:'nearest'})}else if(e.key==='Enter'&&items[active]){close();this.openFile(items[active])}}
  let dirs=0
  while(pending.length&&input.isConnected&&paths.length<2000&&dirs++<128){const {entries}=await api<{entries:Entry[]}>(query('tree',{folder:this.project.folder,path:pending.shift()!}));for(const entry of entries){if(entry.kind==='directory')pending.push(entry.path);else paths.push(entry.path)}draw()}
 }
 async mutate(action:string,extra:object={}){const res=await api<{output:string}>('git',{folder:this.project.folder,action,...extra});await this.refresh();message(res.output)}
 async showDiff(c:Change,staged:boolean){
  modal(c.path)
  const view=node('div','','split-diff'),comparison=node('div','Loading comparison…','hint')
  const hasStaged=c.index!==' '&&c.index!=='?',hasWorking=c.worktree!==' '||c.index==='?'
  if(hasStaged&&hasWorking){
   const modes=node('div','','diff-modes')
   for(const [label,isStaged] of [['Working changes',false],['Staged changes',true]] as const){
    const toggle=button(label,()=>this.showDiff(c,isStaged),'plain-action')
    toggle.setAttribute('aria-pressed',String(staged===isStaged));modes.append(toggle)
   }
   view.append(modes)
  }
  view.append(comparison);content.append(view);content.scrollTop=0
  try{
   const {text}=await api<{text:string}>(query('diff',{folder:this.project.folder,path:c.path,staged:staged?'1':'0',full:'1'}))
   if(!dialog.open||!view.isConnected)return
   comparison.className=''
   comparison.replaceChildren(diffView(text,staged?'HEAD':'Index',staged?'Staged':'Working tree'))
  }catch(error){
   if(view.isConnected)comparison.textContent=error instanceof Error?error.message:'Could not load the comparison.'
  }
 }
 source(){
  const git=this.git;el('branch').querySelector('span')!.textContent=git?.available?git.branch:'Local folder'
  const changes=el('changes');changes.replaceChildren()
  if(!git?.changes.length)changes.append(node('p',git?.available?'Working tree clean':'No Git repository','empty'))
  else for(const c of git.changes){const row=node('div','','change-row'),staged=c.index!==' '&&c.index!=='?',dirty=c.worktree!==' '||c.index==='?';row.append(glyph(fileIcon(c.path),'file-icon'),button(c.path,()=>this.showDiff(c,!dirty),'path'),node('small',mark(c),'git-mark'))
   if(git.topLevel){if(dirty){const b=button('+',()=>this.mutate('stage',{path:c.path}));b.title='Stage '+c.path;row.append(b)}if(staged){const b=button('−',()=>this.mutate('unstage',{path:c.path}));b.title='Unstage '+c.path;row.append(b)}}changes.append(row)}
  const form=el<HTMLFormElement>('commit-form'),input=el<HTMLInputElement>('commit-message')
  form.hidden=!git?.topLevel;const commit=el<HTMLButtonElement>('commit');const update=()=>{commit.disabled=!input.value.trim()||!git?.changes.some(c=>c.index!==' '&&c.index!=='?')};update();input.oninput=update
  form.onsubmit=e=>{e.preventDefault();if(!commit.disabled)run(async()=>{commit.disabled=true;await this.mutate('commit',{message:input.value});input.value='';update()})}
  const push=el<HTMLButtonElement>('push');push.hidden=!git?.topLevel;push.disabled=!git?.remote
  push.onclick=()=>run(async()=>{push.disabled=true;try{await this.mutate('push')}finally{push.disabled=!this.git?.remote}})
  input.onkeydown=e=>{if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();form.requestSubmit()}}
 }
 gitMenu(){choices('Source control',[{label:'Refresh status',do:()=>this.refresh()},{label:'Clone repository',do:()=>this.clone()},...this.gitActions()])}
 gitActions(){
  const actions:Action[]=[];const g=this.git
  if(g?.topLevel){for(const b of g.branches.filter(b=>b!==g.branch))actions.push({label:'Switch to '+b,do:()=>this.mutate('checkout',{branch:b})})
   actions.push({label:'Create branch',do:()=>promptText('Create branch','New branch name','',branch=>this.mutate('branch',{branch}))})
   if(g.remote)for(const a of ['fetch','pull','push'])actions.push({label:a+' remote',do:()=>a==='fetch'?this.mutate(a):confirmAction('Git '+a,'Run git '+a+' for '+g.branch+'?','Continue',()=>this.mutate(a))})
  }
  for(const t of this.tasks.filter(t=>t.id.startsWith('github:')))actions.push({label:t.label,do:()=>this.task(t.id)})
  return actions
 }
 clone(){promptText('Clone repository','HTTPS / SSH URL or local workspace-relative path','',url=>promptText('Clone destination','New folder name',url.split(/[/:]/).at(-1)?.replace(/\.git$/,'')||'',async name=>{const r=await api<{folder:string}>('clone',{folder:this.project.folder,url,name});await this.openProject(r.folder)}))}
 taskList(){const tray=el('tasks');tray.replaceChildren();for(const [label,items] of [['Run & build',this.tasks.filter(t=>!t.id.startsWith('docker:')&&!t.id.startsWith('github:'))],['Docker',this.tasks.filter(t=>t.id.startsWith('docker:'))]] as const){if(!items.length)continue;const d=node('details'),s=node('summary',label);d.append(s);for(const t of items){const b=button(t.label,()=>this.runTask(t.id),'task-choice');b.title=t.command;d.append(b)}tray.append(d)}}
 runTask(id:string){const t=this.tasks.find(t=>t.id===id);if(t)confirmAction(t.label,'Run in the project terminal: '+t.command,'Run task',()=>this.task(id))}
}
function mark(c:Change){return c.index==='?'?'U':(c.worktree.trim()||c.index.trim())}
