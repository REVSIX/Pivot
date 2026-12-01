import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSerialLine, SerialLines } from '../server/serial-telemetry.ts'

test('serial readings recognize vehicle firmware and structured frames', () => {
  assert.deepEqual(parseSerialLine('12:17:05.221 > Minimum Voltage: 3.7210V\tLocation of Minimum Voltage: 4'), [
    { name:'Minimum Voltage', value:3.721, unit:'V' },
    { name:'Location of Minimum Voltage', value:4, unit:'' },
  ])
  assert.deepEqual(parseSerialLine('Cell 8 3.920V  Cell 9 3.910V  '), [
    { name:'Cell 8', value:3.92, unit:'V' },
    { name:'Cell 9', value:3.91, unit:'V' },
  ])
  assert.deepEqual(parseSerialLine('{"uptime":20,"signals":{"brake":2,"wheel":{"right":{"value":-3.1e2,"unit":"rpm"}},"ready":false}}'), [
    { name:'brake', value:2, unit:'' },
    { name:'wheel/right', value:-310, unit:'rpm' },
  ])
  assert.deepEqual(parseSerialLine('=== ADC 0 ==='), [])
  assert.deepEqual(parseSerialLine('error: read failed'), [])
  assert.deepEqual(parseSerialLine('{"rpm":1e999,"cpu":[],"nan":"NaN"}'), [])
})

test('serial chunks preserve line boundaries and recover after an oversized line', () => {
  const incoming:string[]=[]
  const feed=new SerialLines(readings=>incoming.push(...readings.map(r=>r.name+'='+r.value)))
  feed.push('\x1b[3')
  feed.push('2mGLV: 22')
  feed.push('04\x1b[0m\r')
  feed.push('\nBSPD Current: 551\nrpm=412')
  feed.push('0, battery=12.62V\n')
  feed.push('x'.repeat(8200))
  feed.push('rpm=9999\rNext: 18\r')
  assert.deepEqual(incoming,['GLV=2204','BSPD Current=551','rpm=4120','battery=12.62','Next=18'])
})
