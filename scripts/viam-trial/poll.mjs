import { setTimeout as sleep } from 'node:timers/promises'

export const PERIOD_MS = 500
export const STALE_MS = 2000

// Only the read function is injected, not a client with actuator methods.
export async function pollJoints({
  read, durationMs, emit, signal, onReadError = () => {}, now = () => performance.now(),
  pause = ms => sleep(ms, undefined, { signal }), memory = () => process.memoryUsage(),
  utc = () => new Date().toISOString(),
}) {
  const start = now()
  const firstMemory = memory()
  let last = null, previousFailure = false, samples = 0, failures = 0
  let recoveries = 0, maxGapMs = 0, peakRss = firstMemory.rss
  let jointCount = null, nextMemory = start + 60000
  while (!signal?.aborted && now() - start < durationMs) {
    const tick = now()
    let values
    try {
      const sample = (await read())?.values
      if (!Array.isArray(sample) || !sample.length || !sample.every(Number.isFinite))
        throw new Error('invalid sample')
      values = sample
    } catch (error) {
      onReadError(error)
      // Never include an SDK error, response, resource name or credential in output.
      failures++
      previousFailure = true
      const ageMs = last === null ? null : Math.round(now() - last)
      emit({ event: 'sample', at: utc(), robot: 'simulated (operator confirmed)', ageMs,
        state: ageMs === null || ageMs >= STALE_MS ? 'stale' : 'read failed' })
    }
    if (values) {
      const received = now()
      const gapMs = last === null ? null : Math.round(received - last)
      if (gapMs !== null) maxGapMs = Math.max(gapMs, maxGapMs)
      if (previousFailure) {
        recoveries++
        emit({ event: 'recovered', at: utc(), gapMs })
      }
      previousFailure = false
      last = received
      jointCount = values.length
      samples++
      emit({ event: 'sample', at: utc(), robot: 'simulated (operator confirmed)', state: 'fresh',
        ageMs: 0, readMs: Math.round(received - tick), joints: values })
    }
    const currentMemory = memory()
    peakRss = Math.max(peakRss, currentMemory.rss)
    if (now() >= nextMemory) {
      emit({ event: 'memory', at: utc(), elapsedMs: Math.round(now() - start), ...currentMemory })
      nextMemory = now() + 60000
    }
    const delay = Math.min(PERIOD_MS - (now() - tick), durationMs - (now() - start))
    if (delay > 0 && !signal?.aborted) {
      try { await pause(delay) } catch (error) {
        if (!signal?.aborted) throw error
      }
    }
  }
  return { elapsedMs: Math.round(now() - start), samples, failures, recoveries, jointCount,
    maxGapMs, startMemory: firstMemory, endMemory: memory(), peakRss, interrupted: !!signal?.aborted }
}
