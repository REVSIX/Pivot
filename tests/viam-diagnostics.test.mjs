import test from 'node:test'
import assert from 'node:assert/strict'
import { failureKinds, safeErrorInfo } from '../scripts/viam-trial/diagnostics.mjs'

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

test('read failures classify unsupported, missing and invalid data without echoing SDK messages', () => {
  assert.deepEqual(failureKinds(Object.assign(new Error('private'), { code: 12 })), ['method-unsupported'])
  assert.deepEqual(failureKinds(new Error('no pose')), ['no-joint-positions'])
  assert.deepEqual(failureKinds(new Error('invalid sample')), ['invalid-joint-sample'])
})

test('safe status output preserves canonical code and allowlisted error class only', () => {
  const error = Object.assign(new Error('private-context'), { name: 'ConnectError', code: 2 })
  assert.deepEqual(safeErrorInfo(error), { kinds: [], grpcCodes: [2], errorTypes: ['ConnectError'] })
  assert.ok(!JSON.stringify(safeErrorInfo(error)).includes('private-context'))
})
