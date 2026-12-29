import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planFileRun, selectedController } from '../client/src/file-run.ts'

test('the first file owns the embedded viewer; subsequent files are controllers',()=>{
 const first={id:1,runFile:'mirror.py',ended:false}
 const second={id:2,runFile:'controller.py',controller:true,ended:false}
 assert.deepEqual(planFileRun([], 'mirror.py',false),{kind:'first'})
 assert.deepEqual(planFileRun([first],'controller.py',false),{kind:'controller'})
 assert.deepEqual(planFileRun([first],'other.py',true),{kind:'blocked'})
 assert.deepEqual(planFileRun([first,second],'controller.py',false),{kind:'duplicate',id:2})
 assert.deepEqual(planFileRun([{...first,ended:true},second],'other.py',false),{kind:'controller'})
 assert.deepEqual(planFileRun([{...first,ended:true},{...second,ended:true}],'other.py',false),{kind:'first'})
 assert.equal(selectedController([first,second],1),undefined)
 assert.equal(selectedController([first,second],2),second)
 assert.equal(selectedController([first,{...second,ended:true}],2)?.ended,true)
})
