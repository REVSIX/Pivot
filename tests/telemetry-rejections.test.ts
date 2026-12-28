import test from 'node:test'
import assert from 'node:assert/strict'
import { SignalLimitWarnings } from '../client/src/telemetry-rejections.ts'

test('Debug warns only about new rejected names, including overflow, and can reset',()=>{
  const warnings=new SignalLimitWarnings()
  const state=(rejected:string[],rejectedOverflow=false)=>({rejected,rejectedOverflow,signalLimit:128})
  assert.deepEqual(warnings.update(state(['extra'])),['SDK signal limit (128) reached; rejected: extra'])
  assert.deepEqual(warnings.update(state(['extra'])),[])
  assert.deepEqual(warnings.update(state(['extra','another'])),['SDK signal limit (128) reached; rejected: another'])
  assert.equal(warnings.update(state(['extra','another'],true)).length,1)
  assert.deepEqual(warnings.update(state(['extra','another'],true)),[])
  warnings.reset()
  assert.equal(warnings.update(state(['extra'])).length,1)
  assert.deepEqual(warnings.update(state([])),[])
  assert.equal(warnings.update(state(['extra'])).length,1)
})
