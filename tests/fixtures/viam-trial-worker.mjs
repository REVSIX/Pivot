// A local fake. No SDK, network, or credentials.
const mode = process.argv[2]
let reads = 0
process.on('message', message => {
  if (message.type === 'init') {
    if (mode === 'exit-start') process.exit(2)
    process.send({ type: 'ready', rss: 1000 })
  } else if (message.type === 'read') {
    if (mode === 'hang-read' && ++reads > 1) return
    process.send({ type: 'sample', id: message.id,
      values: mode === 'bad-sample' ? [null] : [0,1,2,3,4,5], rss: 1000 })
  } else if (message.type === 'shutdown') process.exit(0)
})
process.on('disconnect', () => process.exit(0))
