import { execFile } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { Router } from 'express'
import { executable } from '../scripts/runtime.mjs'
import { uploadDestination, type PlatformDevice, type PlatformEnvironment, type PlatformProject } from '../shared/platformio.ts'
import { Fault, inside } from './workspace.ts'

const exec = promisify(execFile)

export function platformioPath() {
  if (process.env.PIVOT_PLATFORMIO) return executable('pio', process.env.PIVOT_PLATFORMIO)
  const managed = path.join(process.env.PLATFORMIO_CORE_DIR || path.join(os.homedir(), '.platformio'),
    process.platform === 'win32' ? 'penv/Scripts/pio.exe' : 'penv/bin/pio')
  return executable('pio', managed) || executable('pio') || executable('platformio')
}

function requireCore() {
  const command = platformioPath()
  if (!command) throw new Fault('Install PlatformIO Core or configure PIVOT_PLATFORMIO.', 503)
  return command
}

async function readJson(command: string, cwd: string, args: string[], label: string): Promise<unknown[]> {
  const { stdout } = await exec(command, [...args, '--json-output'], {
    cwd, timeout: 10000, maxBuffer: 1024 * 1024, windowsHide: true,
  }).catch(error => {
    const detail = String(error.stderr || '').trim().slice(0, 240)
    throw new Fault(detail ? label + ' failed. ' + detail : label + ' failed. Check PlatformIO Core.', 422)
  })
  try {
    const value: unknown = JSON.parse(stdout)
    if (Array.isArray(value)) return value
  } catch {}
  throw new Fault(label + ' returned invalid data.', 422)
}

const info = (value: unknown) => typeof value === 'string' ? value : ''

async function config(command: string, cwd: string) {
  const file = await inside(cwd, 'platformio.ini', 'file').catch(error => {
    if (error instanceof Fault && error.status === 404) return null
    throw error
  })
  const environments: (PlatformEnvironment & { hasTargets: boolean })[] = []
  let defaults: string[] = []
  if (file) {
    for (const section of await readJson(command, cwd, ['project', 'config'], 'PlatformIO configuration')) {
      if (!Array.isArray(section) || typeof section[0] !== 'string' || !Array.isArray(section[1])) continue
      const [name, entries] = section
      const values = new Map(entries.filter(entry => Array.isArray(entry) && typeof entry[0] === 'string'))
      if (name === 'platformio') {
        const raw = values.get('default_envs')
        defaults = Array.isArray(raw) ? raw.filter(item => typeof item === 'string') : info(raw).split(/[\s,]+/).filter(Boolean)
      } else if (name.startsWith('env:')) {
        const monitorSpeed = Number(values.get('monitor_speed'))
        const targets = values.get('targets')
        environments.push({
          name: name.slice(4),
          board: info(values.get('board')),
          platform: info(values.get('platform')),
          monitorSpeed: Number.isSafeInteger(monitorSpeed) && monitorSpeed > 0 ? monitorSpeed : undefined,
          monitorPort: info(values.get('monitor_port')),
          uploadPort: info(values.get('upload_port')),
          uploadProtocol: info(values.get('upload_protocol')),
          hasTargets: Array.isArray(targets) ? targets.length > 0 : !!info(targets).trim(),
        })
      }
    }
  }
  return { configured: !!file, environments, defaults }
}

async function devices(command: string, cwd: string) {
  const result: PlatformDevice[] = []
  for (const device of await readJson(command, cwd, ['device', 'list'], 'Serial device discovery')) {
    if (!device || typeof device !== 'object' || !('port' in device)) continue
    const port = info(device.port)
    if (port && !/[\x00-\x1f]/.test(port) && !result.some(item => item.port === port)) {
      result.push({ port, description: 'description' in device ? info(device.description) : '' })
    }
  }
  return result
}

export function platformioRoutes(root: string) {
  const router = Router()
  router.get('/platformio', async (req, res) => {
    const cwd = await inside(root, req.query.folder ?? '.', 'directory')
    const command = requireCore()
    const [project, found] = await Promise.all([
      config(command, cwd),
      devices(command, cwd).then(devices => ({ devices })).catch((error: Error) =>
        ({ devices: [], devicesError: error.message })),
    ])
    res.json({ ...project, ...found } satisfies PlatformProject)
  })
  return router
}

export async function platformioLaunch(cwd: string, params: URLSearchParams) {
  const action = params.get('pio')
  if (action !== 'build' && action !== 'upload' && action !== 'monitor')
    throw new Fault('Choose Build, Upload or Monitor.')
  const command = requireCore()
  const name = params.get('environment') || ''
  const port = params.get('port') || ''
  const baud = params.get('baud') || ''
  const project = await config(command, cwd)
  const selected = project.environments.find(env => env.name === name)
  if ((project.configured || action !== 'monitor' || name) && !selected)
    throw new Fault('Select an environment from platformio.ini.')
  if (action === 'upload' && /^native(?:@|$)/.test(selected?.platform || ''))
    throw new Fault('Native PlatformIO environments build for this computer.')
  const upload = action === 'upload' && selected ? uploadDestination(selected, port) : undefined
  if (action === 'upload' && !upload) throw new Fault('Select a detected upload port.')
  const override = action === 'monitor' ? port : upload?.override
  if (override && !(await devices(command, cwd)).some(device => device.port === override))
    throw new Fault('Selected port is unavailable. Refresh the PlatformIO device list.')

  const environment = name ? ['--environment', name] : []
  if (action === 'monitor') {
    if (baud && (!/^\d{1,8}$/.test(baud) || Number(baud) < 1)) throw new Fault('Enter a valid baud rate.')
    return { command, cwd, args: ['device', 'monitor', '--no-reconnect', '--exit-char', '3', ...environment,
      ...(port ? ['--port', port] : []), ...(baud ? ['--baud', baud] : [])] }
  }
  // An environment can make upload its default target. Bypass configured
  // targets for Build while using the platform's normal build otherwise.
  const target = upload ? ['--target', 'upload', ...(upload.override ? ['--upload-port', upload.override] : [])] :
    selected?.hasTargets ? ['--target', 'buildprog'] : []
  return { command, cwd, args: ['run', ...environment, ...target] }
}
