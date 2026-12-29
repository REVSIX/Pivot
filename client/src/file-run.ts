type FileShell={id:number;runFile?:string;ended:boolean;controller?:boolean}
type FilePlan={kind:'duplicate';id:number}|{kind:'blocked'}|{kind:'controller'}|{kind:'first'}

/** The active file cohort keeps the first run's viewer slot. Other files use a plain terminal. */
export function planFileRun(shells:FileShell[],file:string,explicitViewer:boolean):FilePlan {
 const active=shells.filter(shell=>shell.runFile&&!shell.ended)
 const duplicate=active.find(shell=>shell.runFile===file)
 if(duplicate)return {kind:'duplicate',id:duplicate.id}
 if(!active.length)return {kind:'first'}
 return explicitViewer?{kind:'blocked'}:{kind:'controller'}
}

/** Stop on a selected controller must never fall through to Stop simulation. */
export function selectedController<T extends FileShell>(shells:T[],selected:number):T|undefined {
 return shells.find(shell=>shell.id===selected&&shell.controller)
}
