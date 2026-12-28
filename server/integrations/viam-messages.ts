import type { RobotComponent, RobotLog, RobotMachine } from '../../shared/integrations.ts'

export interface ViamCredentials { keyId: string; key: string }
export interface ViamEndpoints { app: string; signaling: string }
/** A machine from the list, or the address from the machine's Connect tab. */
export type ViamTarget = { machineId: string } | { address: string }

export type FailureKind = 'key' | 'offline' | 'other'
export interface Reading { name: string; value: number | null; unit: string }

export type ToWorker =
  | { type: 'list'; credentials: ViamCredentials; endpoints: ViamEndpoints }
  | { type: 'connect'; credentials: ViamCredentials; endpoints: ViamEndpoints; target: ViamTarget }
  | { type: 'read'; id: number }
  | { type: 'shutdown' }

export type FromWorker =
  | { type: 'machines'; machines: RobotMachine[]; truncated: boolean }
  | { type: 'ready' }
  | { type: 'components'; components: RobotComponent[] }
  | { type: 'sample'; id: number; readings: Reading[] }
  | { type: 'read-failed'; id: number }
  | { type: 'logs'; state: 'streaming' | 'unavailable'; entries: Omit<RobotLog, 'seq'>[]; dropped: number }
  | { type: 'failed'; kind: FailureKind }
