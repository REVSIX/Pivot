/**
 * Pivot integration contract, version 1. Proposed home: shared/integrations.ts
 *
 * The registry handles discovery, setup, commands, health and cleanup. The UI, the
 * HTTP API and MCP tools all call the same operations. First-party adapters only.
 */
import type { Run, RunEvent, Sample, Signal } from './telemetry.ts'

export type JsonSchema = Record<string, unknown>

/** Least to most consequential. device-write and actuate always need approval in Pivot. */
export type Effect = 'observe' | 'simulate' | 'project-write' | 'device-write' | 'actuate'

export type IntegrationState =
  | 'off' | 'unavailable' | 'needs-setup' | 'needs-sign-in' | 'ready' | 'degraded' | 'failed'

export interface Integration {
  /** For example 'wpilib'. Never reused for something else. */
  id: string
  contractVersion: 1
  configVersion: number
  name: string
  summary: string
  platforms: NodeJS.Platform[]
  /** File names the registry may read to detect a project. Nothing runs. */
  markers: string[]
  /** Shown before the user turns it on, and enforced as an allowlist. */
  needs: { programs?: string[]; hosts?: string[]; serial?: boolean; secrets?: string[] }
  /** Metadata only, so the palette can list commands before the adapter loads. */
  operations: Operation[]
  /** Imported only after the user turns the integration on. */
  load(): Promise<Adapter>
}

export interface Operation {
  /** For example 'wpilib.simulate'. */
  id: string
  version: number
  /** Command palette label. */
  title: string
  effect: Effect
  input: JsonSchema
  output: JsonSchema
}

export interface Check {
  /** For example 'wpilib.jdk-missing'. Stable, for tests and documentation. */
  id: string
  level: 'ok' | 'warn' | 'error'
  message: string
  /** Operation id that fixes the problem. */
  fix?: string
}

export interface Context {
  /** Absolute project folder, already resolved with inside(). */
  project: string
  settings: unknown
  signal: AbortSignal
  /** Reads a stored secret for this integration only. Never crosses the API. */
  secret(name: string): Promise<string | undefined>
}

export interface Adapter {
  check(ctx: Context): Promise<Check[]>
  run(ctx: Context, operation: string, input: unknown): Promise<Result | Started>
  migrate?(settings: unknown, from: number): unknown
  viewer?: ViewerProvider
  telemetry?: TelemetryProvider
  targets?: TargetProvider
  /** Stops every process and connection that the adapter owns. */
  dispose(): Promise<void>
}

export type Result = { data: unknown }

/** Long work is owned by RunService in server/runs.ts. */
export type Started =
  | { runId: string } // records signals: simulate, local run, live view
  | { jobId: string } // records a log: build, install, deploy, convert

export type JobStatus = 'running' | 'done' | 'failed' | 'stopped'
  /** The connection was lost during a device change. Read the state again; never retry. */
  | 'unknown'

export type ViewerProvider =
  | { kind: 'scene' } // Pivot draws it
  | { kind: 'frame'; open(ctx: Context): Promise<{ url: string }> } // separate loopback port
  | { kind: 'external'; launch(ctx: Context): Promise<void> }

export interface Target {
  /** The provider's stable id, not an address. */
  id: string
  name: string
  online: boolean | null
  world: 'simulated' | 'real' | 'unknown'
  resources?: { name: string; type: string; model?: string; ready: boolean | null }[]
}

export interface TargetProvider {
  list(ctx: Context): Promise<Target[]>
  inspect(ctx: Context, id: string): Promise<Target>
}

/** Emits only the records in telemetry.ts. The run service creates the run and its id. */
export interface TelemetryProvider {
  signals(ctx: Context): Promise<Omit<Signal, 'clock'>[]>
  subscribe(ctx: Context, run: Run, names: string[], sink: {
    samples(batch: Sample[]): void
    event(event: RunEvent): void
    lost(signal: string, count: number): void
  }): Promise<() => Promise<void>>
}

/** One consequential run, shown to the person and approved once before it starts. Covers every motion it lists. */
export interface Proposal {
  id: string
  operation: string
  target: string
  /** Exactly what will run. Any change needs a new proposal. */
  input: unknown
  /** Hash of operation, target, input and project state. Checked again on execute. */
  digest: string
  requestedBy: 'person' | 'agent'
  reason?: string
  expiresAt: string
  state: 'waiting' | 'approved' | 'denied' | 'expired' | 'used'
}
