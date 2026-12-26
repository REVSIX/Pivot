import test from 'node:test'
import assert from 'node:assert/strict'
import { sdkTraceSegments } from '../client/src/plot.ts'

test('SDK plot splits at invalid samples, preserves time and excludes nulls from value bounds', () => {
  const segments=sdkTraceSegments([2,3,null,5,6].map((value,t)=>({t,value})),100,50)
  assert.deepEqual(segments.map(segment=>segment.map(p=>p.x)),[[0,25],[75,100]])
  assert.equal(segments[0][0].y,47)
  assert.equal(segments[1][1].y,3)
  assert.deepEqual(sdkTraceSegments([{t:0,value:null}],100,50),[])
})
