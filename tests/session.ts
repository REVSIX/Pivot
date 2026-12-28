import { once } from 'node:events'
import type { createWorkbench } from '../server/app.ts'

/** Trade a launch secret for workspace access, as the page does. */
export async function exchange(origin: string, launch: string): Promise<string> {
  const response = await fetch(origin + '/api/session/exchange', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ launch }),
  })
  if (!response.ok) throw new Error('Launch refused: ' + response.status)
  return (await response.json()).token
}
/** Start a test service on a free port and open its first window. */
export async function openWorkbench(wb: Awaited<ReturnType<typeof createWorkbench>>) {
  wb.server.listen(0, '127.0.0.1')
  await once(wb.server, 'listening')
  const origin = 'http://127.0.0.1:' + (wb.server.address() as { port: number }).port
  return { origin, token: await exchange(origin, wb.access.launch()) }
}
