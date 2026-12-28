export type SignalLimitState={rejected:string[];rejectedOverflow:boolean;signalLimit:number}

// The service retains at most 128 distinct rejected names per project.
export class SignalLimitWarnings {
  private seen=new Set<string>()
  private overflow=false
  reset(){this.seen.clear();this.overflow=false}
  update(state:SignalLimitState){
    const current=new Set(state.rejected)
    if([...this.seen].some(name=>!current.has(name)))this.reset()
    const fresh=state.rejected.filter(name=>!this.seen.has(name))
    this.seen=current
    const warnings:string[]=[]
    if(fresh.length)warnings.push('SDK signal limit ('+state.signalLimit+') reached; rejected: '+fresh.join(', '))
    if(state.rejectedOverflow&&!this.overflow)warnings.push('SDK signal limit ('+state.signalLimit+') reached; further rejected names suppressed until telemetry is cleared.')
    this.overflow=state.rejectedOverflow
    return warnings
  }
}
