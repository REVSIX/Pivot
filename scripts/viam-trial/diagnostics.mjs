// Classify only known error signals. Never return error messages, stacks, metadata,
// request headers, URLs or credential text, including nested SDK causes.
export function failureKinds(error) {
  const kinds = new Set()
  const seen = new Set()
  const visit = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 5 || seen.size >= 32) return
    seen.add(value)
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 8)) visit(item, depth + 1)
      return
    }
    const code = value.code
    const message = typeof value.message === 'string' ? value.message : ''
    if (/resource.*(missing|not available|not ready|not initialized)|no resource|resource.*does not exist|cannot find resource/i.test(message)) kinds.add('resource-unavailable')
    if (/cannot read properties|is not a function|undefined is not an object/i.test(message)) kinds.add('javascript-client-error')
    if (code === 16 || /unauthenticated|invalid credentials|invalid api key/i.test(message)) kinds.add('authentication')
    if (code === 7 || /permission denied|forbidden/i.test(message)) kinds.add('permission')
    if (code === 5 || /not found|unknown host/i.test(message)) kinds.add('not-found')
    if (code === 12 || /unimplemented|not implemented|not supported/i.test(message)) kinds.add('method-unsupported')
    if (code === 3) kinds.add('invalid-request')
    if (/^no pose$/i.test(message)) kinds.add('no-joint-positions')
    if (message === 'invalid sample') kinds.add('invalid-joint-sample')
    if (code === 4 || /timed out|deadline exceeded|timeout/i.test(message)) kinds.add('timeout')
    if (code === 14 || /unavailable|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN/i.test(message) ||
        ['ECONNREFUSED','ECONNRESET','ENOTFOUND','EAI_AGAIN'].includes(code)) kinds.add('network-or-machine-unavailable')
    if (/certificate|TLS|SSL/i.test(message) || code === 'CERT_HAS_EXPIRED') kinds.add('tls')
    if (/typeName|Unsupported HTTP version/i.test(message)) kinds.add('grpc-transport')
    if (/RTCPeerConnection|RTCDataChannel|ICE connection|WebRTC.*failed|setRemoteDescription|SDP/i.test(message)) kinds.add('webrtc')
    visit(value.cause, depth + 1)
    visit(value.errors, depth + 1)
  }
  visit(error)
  return [...kinds]
}

export function safeErrorInfo(error) {
  const codes = new Set()
  const types = new Set()
  const seen = new Set()
  function visit(value, depth = 0) {
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 5 || seen.size >= 32) return
    seen.add(value)
    if (Array.isArray(value)) {
      for (const entry of value.slice(0, 8)) visit(entry, depth + 1)
      return
    }
    if (Number.isInteger(value.code) && value.code >= 0 && value.code <= 16) codes.add(value.code)
    if (['Error', 'TypeError', 'RangeError', 'ConnectError', 'AbortError', 'TimeoutError'].includes(value.name))
      types.add(value.name)
    visit(value.cause, depth + 1)
    visit(value.errors, depth + 1)
  }
  visit(error)
  return { kinds: failureKinds(error), grpcCodes: [...codes], errorTypes: [...types] }
}
