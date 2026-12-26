export async function sdk() {
  const wrtc = await import('node-datachannel/polyfill')
  const { createGrpcTransport } = await import('@connectrpc/connect-node')
  globalThis.VIAM = { GRPC_TRANSPORT_FACTORY: options => createGrpcTransport({ httpVersion: '2', ...options }) }
  for (const name of Object.keys(wrtc)) if (name !== 'default') globalThis[name] = wrtc[name]
  if (typeof globalThis.RTCPeerConnection !== 'function') throw new Error('WebRTC missing')
  return import('@viamrobotics/sdk')
}
