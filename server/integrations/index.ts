import { Router } from 'express'
import { Fault } from '../workspace.ts'
import type { IntegrationSummary } from '../../shared/integrations.ts'

/**
 * `observe` operations only read. Anything that changes a device or moves hardware needs
 * a confirmation that the service checks, so add that before adding another effect.
 */
export interface Operation {
  effect: 'observe'
  run(input: Record<string, unknown>): Promise<unknown>
}

export interface Integration {
  summary(): IntegrationSummary
  /** Everything the page needs to draw this integration. Never include a secret. */
  status(after: number): IntegrationSummary
  operations: Record<string, Operation>
  /** Stops every process and connection that the integration owns. */
  close(): Promise<void>
}

export function createIntegrations(integrations: Integration[]) {
  const router = Router()
  const all = new Map(integrations.map(item => [item.summary().id, item]))
  if (all.size !== integrations.length) throw new Error('Integration IDs must be unique.')
  function find(id: string) {
    const integration = all.get(id)
    if (!integration) throw new Fault('Unknown integration.', 404)
    return integration
  }
  router.get('/integrations', (_, res) => {
    res.json([...all.values()].map(item => item.summary()))
  })
  router.get('/integrations/:id', (req, res) => {
    const after = Number(req.query.after ?? 0)
    if (!Number.isSafeInteger(after) || after < 0) throw new Fault('Invalid log cursor.')
    res.json(find(req.params.id).status(after))
  })
  router.post('/integrations/:id/run', async (req, res) => {
    const { operations } = find(req.params.id)
    const name = req.body?.operation
    if (typeof name !== 'string' || !Object.hasOwn(operations, name)) throw new Fault('Unknown operation.', 404)
    const input = req.body.input ?? {}
    if (typeof input !== 'object' || Array.isArray(input)) throw new Fault('Operation input must be an object.')
    res.json(await operations[name].run(input) ?? {})
  })
  return {
    router,
    /** One integration that fails to stop must not keep the others running. */
    close: async () => { await Promise.allSettled([...all.values()].map(item => item.close())) },
  }
}
