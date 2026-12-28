import type {Capture,Frame} from '../client/src/model.ts'
import {Fault} from './workspace.ts'

const HISTORY=2048
const vector=(value:unknown,size?:number):value is number[]=>Array.isArray(value)&&(size===undefined||value.length===size)&&value.every(v=>typeof v==='number'&&Number.isFinite(v))
const matrix=(value:unknown,width:number,size?:number):boolean=>Array.isArray(value)&&(size===undefined||value.length===size)&&value.every(v=>vector(v,width))

function validFrame(value:unknown,reference?:Frame):value is Frame{
  if(!value||typeof value!=='object')return false
  const f=value as Frame
  return typeof f.t==='number'&&Number.isFinite(f.t)&&f.t>=0&&
    vector(f.q,reference?.q.length)&&vector(f.v,reference?.v.length)&&matrix(f.p,2,reference?.p.length)&&
    (f.xyz===undefined ? !reference?.xyz : matrix(f.xyz,3,reference?.xyz?.length??f.p.length))&&
    (f.quat===undefined ? !reference?.quat : matrix(f.quat,4,reference?.quat?.length))&&
    (f.actuatorForce===undefined ? !reference?.actuatorForce : vector(f.actuatorForce,reference?.actuatorForce?.length))&&
    (f.ctrl===undefined ? !reference?.ctrl : vector(f.ctrl,reference?.ctrl?.length))
}

export class FrameBuffer{
  offset=0
  epoch=0
  private reference:Frame
  capture:Capture
  constructor(capture:Capture){
    this.capture=capture
    const frames=capture.frames
    if(!frames.length||frames.length>HISTORY||!validFrame(frames[0]))throw new Fault('Invalid simulation frame.')
    this.reference=frames[0]
    this.validate(frames)
  }
  cursor(){return this.offset+this.capture.frames.length-1}
  private validate(frames:unknown[]){
    if(!frames.every(f=>validFrame(f,this.reference)))throw new Fault('Invalid simulation frame.')
  }
  check(frame:unknown){this.validate([frame])}
  add(frames:Frame[]){
    this.validate(frames)
    this.capture.frames.push(...frames)
    const extra=this.capture.frames.length-HISTORY
    if(extra>0){this.capture.frames.splice(0,extra);this.offset+=extra}
  }
  reset(frames:Frame[]=[]){
    this.validate(frames)
    this.offset=this.cursor()+1
    this.epoch++
    this.capture.frames=[]
    this.add(frames)
  }
  snapshot(after:unknown){
    let n=after===undefined?-1:Number(after)
    if(!Number.isSafeInteger(n)||n< -1)throw new Fault('Invalid frame cursor.')
    if(n>this.cursor())n=-1
    const offset=Math.max(this.offset,n+1)
    return {epoch:this.epoch,cursor:this.cursor(),offset,frames:this.capture.frames.slice(offset-this.offset)}
  }
}
