/**
 * Pivot telemetry contract, version 1. Proposed home: shared/telemetry.ts
 *
 * One model for simulation, tests, hardware and imported logs. The UI, the HTTP
 * API and MCP tools all read these shapes.
 */
export const TELEMETRY_SCHEMA = 'pivot.telemetry/1'

/** How the run was started. Decides which RunService adapter owns it. */
export type RunKind = 'model' | 'script' | 'test' | 'device' | 'serial' | 'import'

/** What produced the measurements. Independent of kind: a script can drive either. */
export type RunWorld = 'simulated' | 'real' | 'mixed'

/**
 * How the run ended, never whether a test passed.
 * `lost` means Pivot or the process went away before the recording was closed.
 */
export type RunStatus = 'running' | 'done' | 'failed' | 'stopped' | 'lost'

export interface Run {
  schema: typeof TELEMETRY_SCHEMA
  /** Created by the server. Sortable by start time (UUIDv7). */
  id: string
  project: string
  title: string
  kind: RunKind
  world: RunWorld
  status: RunStatus
  /** ISO 8601, UTC, from the computer running Pivot. */
  startedAt: string
  endedAt?: string
  clocks: Clock[]
  signals: Signal[]
  /** Everything needed to explain or repeat the run. See Provenance. */
  provenance: Provenance
  /** Present for kind "test". Points at the result, which holds the verdict. */
  test?: { suite: string; test: string; seed: number; resultId: string }
  /** Runs recorded from the same command sequence share a group. */
  group?: string
  recording?: { path: string; bytes: number; complete: boolean }
}

export interface Provenance {
  pivot: string
  platform: string
  git?: { commit: string; dirty: boolean }
  files: { path: string; sha256: string }[]
  engine?: { name: string; version: string; timestepNs: number; integrator: string }
  /**
   * Hardware settings that change behaviour. A calibration is valid only while
   * this matches. Example for SO101: servo variant, supply voltage, firmware,
   * P/I/D, acceleration, torque limit, homing file hash, payload.
   */
  hardware?: Record<string, string | number>
}

export interface Clock {
  id: string
  /**
   * simulation: physics time.
   * device:     stamped by the robot or board.
   * process:    stamped by the user's program (today's ide_telem default).
   * arrival:    stamped by Pivot on receipt (today's serial monitor).
   */
  kind: 'simulation' | 'device' | 'process' | 'arrival'
  /**
   * Estimate of this clock on the arrival clock:
   *   arrival = t * (1 + driftPpm / 1e6) + offsetNs
   * Absent when unknown. Never silently assumed to be zero.
   */
  toArrival?: { offsetNs: number; driftPpm: number; uncertaintyNs: number; method: string }
}

export type SignalRole =
  | 'command' | 'target' | 'measurement' | 'estimate' | 'state'
  | 'error' | 'disturbance' | 'diagnostic'

export interface Signal {
  /**
   * Slash path, unique within the run, stable across runs: this is what
   * comparison matches on. Example: joint/shoulder_lift/position
   */
  name: string
  /** Canonical unit from UNITS, or the source's own text when it is not known. */
  unit: string
  role: SignalRole
  clock: Clock['id']
  /** Adapter or program that produced it. Example: viam, mujoco, serial, sdk. */
  source: string
  type: 'number' | 'boolean' | 'text'
  /**
   * How to read the value between samples. Commands, modes and booleans hold.
   * Continuous measurements are linear. Wrong here means wrong residuals.
   */
  between: 'linear' | 'hold'
  /** Set for angles that wrap, so they are unwrapped before subtraction. */
  wrapsAt?: number
  frame?: string
  limits?: { min?: number; max?: number }
  /** What the source reported, when Pivot converted it. Example: { unit: 'deg', scale: 0.0174533 } */
  original?: { name?: string; unit: string; scale: number; offset?: number }
}

/**
 * Times are integer nanoseconds from the start of the run on the signal's clock.
 * JavaScript holds these exactly for runs up to 104 days.
 */
export interface Sample {
  signal: Signal['name']
  t: number
  /** null marks a value the program logged that was not finite. A missing sample is a gap. */
  value: number | boolean | string | null
  /** Pivot's receive time, when it differs from t. */
  receivedAt?: number
  /** Half-width of the possible sampling time, for request/reply sources. */
  uncertaintyNs?: number
  /** Goes up on reset or whenever the clock goes backwards. Lines never join epochs. */
  epoch?: number
}

export interface RunEvent {
  t: number
  clock: Clock['id']
  level: 'info' | 'warning' | 'error'
  /** Stable code for tools: connection.lost, fault.injected, check.failed, run.reset ... */
  code: string
  text: string
  data?: Record<string, unknown>
}

/** Live read. Each signal has its own ring, so a fast signal cannot evict a slow one. */
export interface LiveWindow {
  runId: string
  /** Opaque. Pass it back unchanged. Never moves backwards. */
  cursor: string
  /** True when samples were thinned for display. Full data is in the recording. */
  thinned: boolean
  samples: Sample[]
  lost: { signal: string; count: number }[]
}

/** Saved, shareable description of a comparison. Results are recomputed from it. */
export interface Comparison {
  schema: 'pivot.comparison/1'
  reference: string
  candidate: string
  pairs: { reference: string; candidate: string; tolerance?: number }[]
  align: {
    method: 'shared-clock' | 'event' | 'command-start' | 'manual'
    offsetNs: number
    driftPpm: number
  }
  /** Lag is measured and reported. It is removed only when the person asks. */
  removeLag: boolean
  /** Longest gap that may be bridged when resampling. Default: 2.5 sample periods. */
  maxGapNs?: number
  interval?: { from: number; to: number }
}

/** Residual is always reference minus candidate, in the reference signal's unit. */
export interface ComparisonResult {
  pair: number
  samples: number
  rms: number
  maxAbs: number
  bias: number
  lagNs: number | null
  /** Peak correlation behind lagNs. Below 0.8 the lag is shown as unknown. */
  lagConfidence: number | null
  gaps: { from: number; to: number; missing: number }[]
}

/** Only exact, unambiguous conversions. Anything else stays as reported. */
export const UNITS: Record<string, { canonical: string; scale: number }> = {
  rad: { canonical: 'rad', scale: 1 },
  deg: { canonical: 'rad', scale: Math.PI / 180 },
  '°': { canonical: 'rad', scale: Math.PI / 180 },
  'rad/s': { canonical: 'rad/s', scale: 1 },
  'deg/s': { canonical: 'rad/s', scale: Math.PI / 180 },
  m: { canonical: 'm', scale: 1 },
  mm: { canonical: 'm', scale: 1e-3 },
  'm/s': { canonical: 'm/s', scale: 1 },
  'mm/s': { canonical: 'm/s', scale: 1e-3 },
  'N·m': { canonical: 'N·m', scale: 1 },
  N: { canonical: 'N', scale: 1 },
  V: { canonical: 'V', scale: 1 },
  mV: { canonical: 'V', scale: 1e-3 },
  A: { canonical: 'A', scale: 1 },
  mA: { canonical: 'A', scale: 1e-3 },
  s: { canonical: 's', scale: 1 },
  ms: { canonical: 's', scale: 1e-3 },
  '°C': { canonical: '°C', scale: 1 },
}
