import { button, hue, node } from './ui.ts'

export type SerialPoint = { name:string; t:number; value:number; unit:string }
type Snapshot = { history:readonly SerialPoint[]; latest:ReadonlyMap<string,SerialPoint> }
type Card = { root:HTMLElement; canvas:HTMLCanvasElement; value:HTMLOutputElement; unit:HTMLElement; scale:HTMLElement }

const DISPLAY_COLORS = ['trace-b','trace-a','accent','green','danger']
const empty:Snapshot = { history:[], latest:new Map() }

export class SerialDashboard {
  private live = empty
  private held?:Snapshot
  private chartData = new Map<string,SerialPoint[]>()
  private cards = new Map<string,Card>()
  private visible = new Set<string>()
  private watcher?:IntersectionObserver
  private resize?:ResizeObserver
  private host?:HTMLElement
  private frame = 0
  private watching = false
  private filter = ''
  private seconds = 15
  private hover?:number
  private end = 0
  private summary = node('p', '', 'serial-summary')
  private grid = node('div', '', 'serial-grid')
  private emptyState = node('div', '', 'serial-empty')
  private notice = node('p')
  private hold = button('Hold view', () => this.toggleHold(), 'plain-action')

  constructor(private readonly connect:()=>void) {}

  reset(){
    this.unmount()
    this.live=empty
    this.held=undefined
    this.filter=''
  }

  unmount(){
    if(!this.host)return
    this.watcher?.disconnect()
    this.resize?.disconnect()
    this.visible.clear()
    this.cards.clear()
    this.chartData.clear()
    this.grid.replaceChildren()
    this.host=undefined
    this.hover=undefined
    cancelAnimationFrame(this.frame)
    this.frame=0
  }

  private mount(host:HTMLElement){
    this.unmount()
    this.host=host
    const search=node('input')
    search.type='search'
    search.placeholder='Find a signal'
    search.setAttribute('aria-label','Find a serial signal')
    search.value=this.filter
    search.oninput=()=>{this.filter=search.value;this.update()}
    const period=node('select')
    period.setAttribute('aria-label','Serial time window')
    for(const seconds of [5,15,30,60]){
      const option=node('option',seconds+' s')
      option.value=String(seconds)
      period.append(option)
    }
    period.value=String(this.seconds)
    period.onchange=()=>{this.seconds=Number(period.value);this.update()}
    const status=node('div','','serial-heading')
    status.append(node('h2','Serial signals'),this.summary)
    const controls=node('div','','serial-controls')
    const connect=button('PlatformIO',()=>this.connect(),'plain-action')
    controls.append(search,period,this.hold,connect)
    const header=node('div','','serial-dashboard-head')
    header.append(status,controls)
    this.emptyState.replaceChildren(node('strong','No signals to show'),this.notice)
    host.replaceChildren(header,this.emptyState,this.grid)
    this.watcher=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const name=(entry.target as HTMLElement).dataset.signal!
        if(entry.isIntersecting)this.visible.add(name)
        else this.visible.delete(name)
      }
      this.schedule()
    },{root:host,rootMargin:'40px'})
    this.resize=new ResizeObserver(()=>this.schedule())
    this.resize.observe(this.grid)
  }

  paint(host:HTMLElement,history:readonly SerialPoint[],latest:ReadonlyMap<string,SerialPoint>,watching:boolean){
    const changed=this.host!==host || this.live.history!==history || this.live.latest!==latest || this.watching!==watching
    if(this.host!==host)this.mount(host)
    this.live={history,latest}
    this.watching=watching
    if(changed)this.update()
    else this.schedule()
  }

  private toggleHold(){
    this.held=this.held?undefined:this.live
    this.hover=undefined
    this.update()
  }

  private update(){
    const data=this.held??this.live
    this.end=data.history.at(-1)?.t??0
    const needle=this.filter.trim().toLowerCase()
    const names=[...data.latest.keys()].filter(name=>name.toLowerCase().includes(needle))
    this.summary.textContent=(this.watching?(this.held?'View held · collecting':data.latest.size?'Monitoring':'Waiting for readings'):'Disconnected')
      +' · '+data.latest.size+' signal'+(data.latest.size===1?'':'s')
    this.summary.dataset.live=String(this.watching)
    this.hold.textContent=this.held?'Resume live':'Hold view'
    this.hold.disabled=!this.held&&!data.latest.size
    this.hold.setAttribute('aria-pressed',String(!!this.held))
    this.emptyState.hidden=!!names.length
    this.notice.textContent=data.latest.size?'Try a different signal name.':
      this.watching?'Readings appear as the device prints numbers such as GLV: 2204.':
        'Open a serial monitor in PlatformIO to view connected device output here.'
    const shown=new Set(names)
    for(const [name,card] of this.cards){
      if(shown.has(name))continue
      this.watcher?.unobserve(card.root)
      this.visible.delete(name)
      card.root.remove()
      this.cards.delete(name)
    }
    this.chartData.clear()
    for(const point of data.history){
      if(point.t < this.end-this.seconds || !shown.has(point.name))continue
      let list=this.chartData.get(point.name)
      if(!list){list=[];this.chartData.set(point.name,list)}
      list.push(point)
    }
    for(const name of names){
      const card=this.cards.get(name)??this.addCard(name)
      const point=data.latest.get(name)!
      card.value.textContent=format(point.value)
      card.unit.textContent=point.unit
    }
    this.schedule()
  }

  private addCard(name:string){
    const label=name.slice('Serial/'.length)
    const root=node('article','','serial-card')
    root.dataset.signal=name
    const title=node('h3',label)
    title.title=label
    const reading=node('div','','serial-reading')
    const value=node('output')
    const unit=node('span')
    reading.append(value,unit)
    const canvas=node('canvas')
    canvas.setAttribute('aria-label',label+' history')
    canvas.setAttribute('role','img')
    const scale=node('p','','serial-scale')
    root.append(title,reading,canvas,scale)
    canvas.onpointermove=event=>{
      this.hover=Math.max(0,Math.min(1,(event.offsetX-3)/Math.max(1,canvas.clientWidth-6)))
      this.schedule()
    }
    canvas.onpointerleave=()=>{this.hover=undefined;this.schedule()}
    this.grid.append(root)
    this.watcher?.observe(root)
    const card={root,canvas,value,unit,scale}
    this.cards.set(name,card)
    return card
  }

  private schedule(){
    if(!this.frame && this.host){
      this.frame=requestAnimationFrame(()=>{
        this.frame=0
        const colors=DISPLAY_COLORS.map(hue)
        const grid=hue('grid')
        const marker=hue('muted')
        const points=(this.held??this.live).latest
        for(const name of this.visible){
          const card=this.cards.get(name), latest=points.get(name)
          if(!card||!latest)continue
          let index=0
          for(const char of name)index=(index*31+char.charCodeAt(0))>>>0
          const samples=this.chartData.get(name)??[]
          const start=this.end-this.seconds
          const stats=draw(card.canvas,samples,start,this.seconds,colors[index%colors.length],grid,marker,this.hover)
          const cursor=this.hover===undefined?undefined:start+this.hover*this.seconds
          const sample=cursor===undefined?undefined:samples.findLast(p=>p.t<=cursor)
          card.value.textContent=format(sample?.value??latest.value)
          card.scale.textContent=cursor!==undefined?
            't '+Math.max(0,cursor).toFixed(2)+' s'+(sample?'':' · No sample'):
            stats?format(stats.min)+' … '+format(stats.max)+'   ·   Last '+this.seconds+' s':'No samples in the selected window'
        }
      })
    }
  }
}

function format(value:number){
  const abs=Math.abs(value)
  return abs>=1e6||abs>0&&abs<.001 ? value.toExponential(2) :
    value.toLocaleString(undefined,{maximumFractionDigits:3})
}

function draw(canvas:HTMLCanvasElement,samples:SerialPoint[],start:number,seconds:number,ink:string,grid:string,marker:string,hover?:number){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  const ratio=Math.min(devicePixelRatio||1,2)
  if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
    canvas.width=Math.round(w*ratio)
    canvas.height=Math.round(h*ratio)
  }
  const g=canvas.getContext('2d')
  if(!g)return
  g.setTransform(ratio,0,0,ratio,0,0)
  g.clearRect(0,0,w,h)
  g.strokeStyle=grid
  g.lineWidth=1
  g.beginPath()
  for(let index=1;index<4;index++){
    g.moveTo(w*index/4,0);g.lineTo(w*index/4,h)
    g.moveTo(0,h*index/4);g.lineTo(w,h*index/4)
  }
  g.stroke()
  if(!samples.length)return
  let min=Infinity,max=-Infinity
  for(const point of samples){min=Math.min(point.value,min);max=Math.max(point.value,max)}
  const magnitude=Math.max(1,Math.abs(min),Math.abs(max))
  const range=max/magnitude-min/magnitude
  const x=(fraction:number)=>3+fraction*(w-6)
  const y=(value:number)=>range?h-5-(value/magnitude-min/magnitude)/range*(h-10):h/2
  const points=samples.map(point=>[x((point.t-start)/seconds),y(point.value)])
  g.beginPath()
  for(const [i,[px,py]] of points.entries())if(i)g.lineTo(px,py);else g.moveTo(px,py)
  g.strokeStyle=ink;g.lineWidth=1.65;g.lineJoin='round'
  g.stroke()
  if(points.length>1){
    g.lineTo(points.at(-1)![0],h)
    g.lineTo(points[0][0],h)
    g.closePath()
    const gradient=g.createLinearGradient(0,0,0,h)
    gradient.addColorStop(0,ink)
    gradient.addColorStop(1,'transparent')
    g.globalAlpha=.16
    g.fillStyle=gradient;g.fill();g.globalAlpha=1
  }
  const [lastX,lastY]=points.at(-1)!
  g.beginPath();g.arc(lastX,lastY,2.4,0,Math.PI*2);g.fillStyle=ink;g.fill()
  if(hover!==undefined){
    g.strokeStyle=marker;g.lineWidth=1;g.setLineDash([3,3])
    g.beginPath();g.moveTo(x(hover),0);g.lineTo(x(hover),h);g.stroke();g.setLineDash([])
  }
  return {min,max}
}
