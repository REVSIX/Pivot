import { uploadDestination, type PlatformAction, type PlatformProject, type PlatformRun } from '../../shared/platformio.ts'
import { api, button, close, confirmAction, content, dialog, modal, node, pref, query, readPref } from './ui.ts'

type ActiveRun = { name: string; monitor: boolean }
type Actions = {
  active: () => ActiveRun | undefined
  launch: (run: PlatformRun) => Promise<void>
  disconnect: () => Promise<void>
  view: () => void
  terminal: () => void
}

export async function openPlatformIO(folder: string, actions: Actions, preferMonitor = false) {
  modal('PlatformIO')
  const panel = node('div', '', 'platformio-panel')
  const status = node('p', 'Reading project environments and serial ports…', 'platformio-status')
  status.setAttribute('role', 'status')
  panel.append(status)
  content.append(panel)

  let project: PlatformProject
  try {
    project = await api<PlatformProject>(query('platformio', { folder }))
  } catch (error) {
    if (panel.isConnected) status.textContent = error instanceof Error ? error.message : String(error)
    return
  }
  if (!dialog.open || !panel.isConnected) return
  const storage = 'platformio.' + folder
  const saved = readPref<{ environment?:string; port?:string; baud?:string }>(storage, {})
  const environment = node('select')
  const ports = node('select')
  const baud = node('input')
  baud.type = 'text'
  baud.inputMode = 'numeric'
  baud.pattern = '[0-9]{1,8}'
  baud.maxLength = 8
  baud.value = saved.baud || ''

  function option(select:HTMLSelectElement, value:string, label:string) {
    const entry = node('option', label)
    entry.value = value
    select.append(entry)
  }
  for (const env of project.environments) option(environment, env.name, env.name)
  environment.value = [saved.environment, ...project.defaults, project.environments[0]?.name]
    .find(name => project.environments.some(env => env.name === name)) || ''
  environment.disabled = !project.environments.length
  if (environment.disabled) option(environment, '', 'No PlatformIO environment')
  option(ports, '', 'Project setting or automatic')
  for (const device of project.devices) option(ports, device.port,
    device.description ? device.port + ' · ' + device.description : device.port)
  ports.value = project.devices.some(device => device.port === saved.port) ? saved.port! : ''
  const details = node('div', '', 'platformio-details')
  const form = node('div', '', 'platformio-fields')
  for (const [label, control] of [['Environment', environment], ['Serial port', ports], ['Monitor baud override', baud]] as const) {
    const field = node('label', label)
    field.append(control)
    form.append(field)
  }
  function save() {
    pref(storage, { environment: environment.value, port: ports.value, baud: baud.value })
  }
  function start(pio:PlatformAction){
    if (pio === 'monitor' && !baud.reportValidity()) return
    const run:PlatformRun = {pio,environment:environment.value,port:ports.value,baud:baud.value}
    save()
    if (pio === 'upload') {
      const env = project.environments.find(item => item.name === run.environment)
      const target = env && uploadDestination(env, ports.value)
      if (!target) return
      const draining = actions.active()?.monitor
      confirmAction('Upload firmware',
        'Flash ' + run.environment + ' to ' + target.label + '?' + (draining ? ' Pivot will disconnect the serial monitor first.' : ''),
        'Upload firmware', async () => {
          if (draining) await actions.disconnect()
          await actions.launch(run)
        })
    } else {
      close()
      return actions.launch(run)
    }
  }
  const build = button('Build', () => start('build'), 'plain-action')
  const upload = button('Upload…', () => start('upload'), 'plain-action')
  const monitor = button('Open serial monitor', () => start('monitor'), 'plain-action platformio-primary')
  const view = button('View serial telemetry', () => { close(); actions.view() }, 'plain-action')
  const terminal = button('Terminal output', () => { close(); actions.terminal() }, 'plain-action')
  const disconnect = button('Disconnect monitor', () => { close(); return actions.disconnect() }, 'plain-action')
  const refresh = button('Refresh devices', () => openPlatformIO(folder, actions, preferMonitor), 'plain-action')
  const controls = node('div', '', 'platformio-actions')
  controls.append(build, upload, monitor, disconnect, view, terminal, refresh)
  panel.replaceChildren(status, form, details, controls)

  function update(){
    const env = project.environments.find(item => item.name === environment.value)
    const active = actions.active()
    const target = env && uploadDestination(env, ports.value)
    const envDetails = [env?.board, env?.platform, (env?.monitorSpeed ?? 9600) + ' baud']
    if (env?.monitorPort) envDetails.push('Monitor ' + env.monitorPort)
    if (target) envDetails.push('Upload ' + target.label)
    details.textContent = envDetails.filter(Boolean).join(' · ')
    status.textContent = active?.name || project.devicesError ||
      (project.configured ? 'Settings read from platformio.ini' : 'No platformio.ini in this folder. You can still monitor a serial port.')
    build.disabled = !env || !!active
    upload.disabled = !env || /^native(?:@|$)/.test(env.platform) || !target || (!!active && !active.monitor)
    monitor.disabled = !!active || (project.configured ? !env : !ports.value)
    disconnect.hidden = !active?.monitor
    terminal.hidden = !active
  }
  panel.addEventListener('platformio-change',update)
  for(const input of [environment,ports,baud])input.onchange=()=>{save();update()}
  update()
  if(preferMonitor&&!monitor.disabled)monitor.focus()
  else if(!environment.disabled)environment.focus()
}
