import test from 'node:test'
import assert from 'node:assert/strict'
import { failureKinds } from '../scripts/viam-trial/diagnostics.mjs'

test('nested transport and authentication failures emit only fixed classifications', () => {
  const marker = 'PRIVATE-CONTEXT'
  const auth = Object.assign(new Error(marker), { code: 16, metadata: marker })
  const error = new Error(marker, { cause: [auth, new Error('RTCPeerConnection failed ' + marker)] })
  assert.deepEqual(failureKinds(error), ['authentication', 'webrtc'])
  assert.ok(!JSON.stringify(failureKinds(error)).includes(marker))
})
test('unknown and cyclic causes do not leak details', () => {
  const error = new Error('private-context')
  error.cause = error
  assert.deepEqual(failureKinds(error), [])
})
