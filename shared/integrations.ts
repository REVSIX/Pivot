/** What the service tells the page about one integration. */
export type IntegrationState = 'needs-sign-in' | 'ready' | 'active' | 'failed'

export interface IntegrationSummary {
  id: string
  name: string
  summary: string
  state: IntegrationState
}

export type RobotWorld = 'real' | 'simulated'
/** `lost` keeps retrying. `refused` and `stopped` wait for the user. */
export type RobotPhase = 'connecting' | 'live' | 'lost' | 'refused' | 'stopped'

export interface RobotMachine {
  id: string
  name: string
  location: string
  online: boolean | null
  /** Seconds since the machine was last online, if it is offline and Viam knows. */
  offlineSeconds?: number
}

export interface RobotComponent {
  name: string
  type: 'arm' | 'gripper'
  signals: string[]
}

export interface RobotLog {
  seq: number
  time: string
  level: string
  logger: string
  message: string
}

export interface RobotConnection {
  folder: string
  name: string
  world: RobotWorld
  phase: RobotPhase
  message: string
  components: RobotComponent[]
  /** Time since the last joint reading arrived, or null before the first one. */
  ageMs: number | null
  hz: number
  logs: 'waiting' | 'streaming' | 'unavailable'
}

export interface ViamStatus extends IntegrationSummary {
  signedIn: boolean
  /** Where the key in use came from, never the key. */
  keySource: 'pasted' | 'environment' | null
  /** Why the key in the environment variables can't be used, or an empty string. */
  keyProblem: string
  connection: RobotConnection | null
  logs: RobotLog[]
  logCursor: number
}

/** Older data is shown as stale. */
export const STALE_MS = 2000
