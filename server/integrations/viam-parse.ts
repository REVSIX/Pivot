import type { FailureKind } from './viam-messages.ts'

export interface JointName { name: string; unit: string }

/**
 * Joint names in the order Viam reports positions, which follows the chain from the base.
 * Returns nothing if the model can't be read as one chain, because a wrong name is worse than a number.
 */
export function jointNames(model: unknown): JointName[] {
  type Item = { id?: unknown; type?: unknown; parent?: unknown }
  const { links, joints } = (model ?? {}) as { links?: Item[]; joints?: Item[] }
  if (!Array.isArray(links) || !Array.isArray(joints)) return []
  const items = [...links, ...joints]
  const ids = new Set(items.map(item => item.id))
  const roots = items.filter(item => !ids.has(item.parent))
  if (roots.length !== 1 || ids.size !== items.length) return []
  const result: JointName[] = []
  let current: Item | undefined = roots[0]
  for (let count = 0; current; count++) {
    if (count > items.length) return []
    if (joints.includes(current) && current.type !== 'fixed') {
      if (typeof current.id !== 'string' || !current.id || current.id.length > 40 || /[\x00-\x1f]/.test(current.id)) return []
      result.push({ name: current.id, unit: current.type === 'prismatic' ? 'mm' : 'deg' })
    }
    const id: unknown = current.id
    const next: Item[] = items.filter(item => item.parent === id)
    if (next.filter(item => joints.includes(item)).length > 1) return []
    // A tool link can hang beside the next joint. Follow the joint.
    current = next.find(item => joints.includes(item)) ?? next[0]
  }
  return result.length === joints.filter(item => item.type !== 'fixed').length ? result : []
}

/** Decides what the user can do about an SDK error. Its text never leaves the worker. */
export function failureKind(error: unknown): FailureKind {
  const seen = new Set<unknown>()
  let kind: FailureKind = 'other'
  const visit = (value: unknown, depth: number) => {
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 5 || seen.size > 32) return
    seen.add(value)
    if (Array.isArray(value)) { value.slice(0, 8).forEach(item => visit(item, depth + 1)); return }
    const { code, message, cause, errors } = value as { code?: unknown; message?: unknown; cause?: unknown; errors?: unknown }
    const text = typeof message === 'string' ? message : ''
    if (code === 16 || code === 7 || /unauthenticated|invalid credentials|permission.?denied/i.test(text)) kind = 'key'
    else if (kind === 'other' && (code === 14 || code === 5 || /offline|not found|unavailable/i.test(text))) kind = 'offline'
    visit(cause, depth + 1)
    visit(errors, depth + 1)
  }
  visit(error, 0)
  return kind
}
