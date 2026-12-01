export type PlatformAction = 'build' | 'upload' | 'monitor'

export interface PlatformEnvironment {
  name: string
  board: string
  platform: string
  monitorSpeed?: number
  monitorPort: string
  uploadPort: string
  uploadProtocol: string
}

export interface PlatformDevice {
  port: string
  description: string
}

export interface PlatformProject {
  configured: boolean
  environments: PlatformEnvironment[]
  defaults: string[]
  devices: PlatformDevice[]
  devicesError?: string
}

export interface PlatformRun {
  pio: PlatformAction
  environment?: string
  port?: string
  baud?: string
}

export function uploadDestination(environment: PlatformEnvironment, serialPort: string) {
  // These uploaders use USB bootloader or debug-probe discovery, so the
  // serial device selected for monitoring should not override their target.
  const usb = ['dfu', 'stlink', 'teensy-cli', 'teensy-gui', 'jlink', 'cmsis-dap']
    .includes(environment.uploadProtocol)
  if (!usb && serialPort) return { label: serialPort, override: serialPort }
  if (environment.uploadPort) return { label: environment.uploadPort, override: '' }
  if (usb) return { label: environment.uploadProtocol + ' device (automatic)', override: '' }
}
