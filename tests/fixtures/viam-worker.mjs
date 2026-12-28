// Stands in for server/integrations/viam-worker.ts. The key chooses the behavior.
let mode = '', reads = 0
const send = message => process.send(message)
process.on('disconnect', () => process.exit(0))
process.on('message', message => {
  // Windows can take a while to end a process.
  if (message.type === 'shutdown') { setTimeout(() => process.exit(0), mode === 'slow-exit' ? 300 : 0); return }
  if (message.type === 'list') {
    mode = message.credentials.key
    if (mode === 'refused') send({ type: 'failed', kind: 'key' })
    else if (mode !== 'hang') send({ type: 'machines', truncated: false, machines: [{ id: 'm1', name: 'bench', location: 'Lab', online: true }] })
  }
  if (message.type === 'connect') {
    mode = message.credentials.key
    if (mode === 'refused') { send({ type: 'failed', kind: 'key' }); return }
    if (mode === 'offline') { send({ type: 'failed', kind: 'offline' }); return }
    send({ type: 'components', components: [{ name: 'arm', type: 'arm', signals: ['arm/waist/position'] }] })
    send({ type: 'ready' })
    send({ type: 'logs', state: 'streaming', dropped: 0, entries: Array.from({ length: mode === 'chatty' ? 700 : 1 }, (_, index) =>
      ({ time: new Date(0).toISOString(), level: 'warn', logger: 'arm', message: 'line ' + index })) })
  }
  if (message.type === 'read') {
    reads++
    // Hangs without answering, as the SDK did when the network was lost.
    if (mode === 'hang-after-3' && reads > 3) return
    send({ type: 'sample', id: message.id, readings: [{ name: 'arm/waist/position', value: reads, unit: 'deg' }] })
  }
})
