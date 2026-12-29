import { STALE_MS, type RobotConnection, type RobotLog, type RobotMachine, type RobotWorld, type ViamStatus } from '../../shared/integrations.ts'
import { api, button, close, content, dialog, el, modal, node, pref, query, readPref, report, run } from './ui.ts'

type Actions = {
  /** Null when no robot is connected for the open project. */
  changed: (connection: RobotConnection | null) => void
  log: (entry: RobotLog) => void
  view: () => void
}

const operation = <T>(name: string, input: object = {}) =>
  api<T>('integrations/viam/run', { operation: name, input })

const isStale = (robot: RobotConnection) => robot.phase !== 'live' || robot.ageMs === null || robot.ageMs > STALE_MS
const worldLabel = (world: RobotWorld) => world === 'real' ? 'Real robot' : 'Simulated robot'

function stateLabel(robot: RobotConnection) {
  const age = robot.ageMs === null ? '' : ' · last reading ' + (robot.ageMs / 1000).toFixed(robot.ageMs < 10_000 ? 1 : 0) + ' s ago'
  if (robot.phase === 'live' && !robot.components.length) return 'Connected · no arm or gripper found on this robot'
  if (robot.phase === 'live' && !isStale(robot)) return 'Live · ' + robot.hz.toFixed(robot.hz < 10 ? 1 : 0) + ' readings/s'
  return (robot.message || 'Stale · waiting for the robot') + age
}

/** Follows the service's robot connection and draws its strip in the Debug panel. */
export class ViamView {
  private folder = ''
  private generation = 0
  private cursor = 0
  private timer = 0
  private connection: RobotConnection | null = null
  private signedIn = false
  private keySource: ViamStatus['keySource'] = null
  private keyProblem = ''
  private readonly actions: Actions

  constructor(actions: Actions) {
    this.actions = actions
    el('viam').onclick = () => this.open()
    el('robot-strip').append(node('i', '', 'dot'), node('strong'), node('span', '', 'robot-world'), node('span', '', 'robot-state'),
      node('span', '', 'stretch'), button('Disconnect', () => this.disconnect(), 'robot-action'))
  }

  setProject(folder: string) {
    const changed = this.folder && this.folder !== folder && this.connection
    this.generation++
    this.folder = folder
    this.cursor = 0
    this.connection = null
    this.paint()
    // The connection belongs to the project that started it.
    if (changed) run(() => operation('disconnect'))
    this.schedule(0)
  }

  private schedule(delay: number) {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.poll(), delay)
  }

  private async poll() {
    const generation = this.generation
    try {
      const status = await api<ViamStatus>(query('integrations/viam', { after: String(this.cursor) }))
      if (generation !== this.generation) return
      this.signedIn = status.signedIn
      this.keySource = status.keySource
      this.keyProblem = status.keyProblem
      this.connection = status.connection?.folder === this.folder ? status.connection : null
      if (this.connection) {
        status.logs.forEach(this.actions.log)
        this.cursor = status.logCursor
      }
    } catch {
      if (generation !== this.generation) return
      // Without the service nothing here is current.
      if (this.connection) this.connection = { ...this.connection, phase: 'lost', message: 'Pivot’s service is not answering.' }
    }
    this.paint()
    // Another window of the same service can connect or disconnect.
    this.schedule(this.connection ? 500 : 5000)
  }

  private paint() {
    const strip = el('robot-strip'), robot = this.connection
    strip.hidden = !robot
    el('viam').dataset.active = String(!!robot && !isStale(robot))
    el('debug-content').classList.toggle('robot-stale', !!robot && isStale(robot))
    if (robot) {
      const [dot, name, world, state] = strip.children as unknown as HTMLElement[]
      dot.dataset.stale = String(isStale(robot))
      name.textContent = robot.name
      world.textContent = worldLabel(robot.world)
      world.dataset.world = robot.world
      state.textContent = stateLabel(robot)
      state.title = state.textContent
    }
    this.actions.changed(robot)
    content.querySelector('.viam-panel')?.dispatchEvent(new Event('viam-change'))
  }

  async disconnect() {
    await operation('disconnect')
    await this.poll()
  }

  open() {
    if (this.connection) this.connected()
    else this.signIn()
  }

  private panel(title: string) {
    modal(title)
    const panel = node('div', '', 'platformio-panel viam-panel')
    content.append(panel)
    return panel
  }

  private connected() {
    const panel = this.panel('Viam')
    const state = node('p', '', 'platformio-status')
    state.setAttribute('role', 'status')
    const parts = node('div', '', 'platformio-details')
    const controls = node('div', '', 'platformio-actions')
    controls.append(button('View joints', () => { close(); this.actions.view() }, 'plain-action platformio-primary'),
      button('Choose another robot', () => this.signedIn ? this.robots() : this.signIn(), 'plain-action'),
      button('Disconnect', async () => { await this.disconnect(); close() }, 'plain-action'))
    panel.append(state, parts, node('p', 'Pivot only reads from this robot. Disconnecting doesn’t stop a motion that something else started.', 'hint'), controls)
    const update = () => {
      const robot = this.connection
      state.textContent = robot ? robot.name + ' · ' + worldLabel(robot.world) + ' · ' + stateLabel(robot) : 'Disconnected.'
      parts.replaceChildren(...(robot?.components ?? []).map(item => node('div',
        item.name + ' · ' + (item.signals.length ? item.signals.length + (item.type === 'arm' ? ' joints' : ' value') : item.type + ' without readings'))))
      if (robot?.logs === 'unavailable') parts.append(node('div', 'Robot logs aren’t available with this key.'))
    }
    panel.addEventListener('viam-change', update)
    update()
  }

  private signIn(problem = '') {
    if (this.signedIn && !problem) return this.robots()
    const panel = this.panel('Connect to Viam')
    const form = node('form', '', 'viam-form')
    const field = (label: string, type: string, placeholder = '') => {
      const input = node('input'), wrapper = node('label', label)
      input.type = type
      input.placeholder = placeholder
      input.autocomplete = 'off'
      input.spellcheck = false
      wrapper.append(input)
      return { input, wrapper }
    }
    const id = field('API key ID', 'text'), key = field('API key', 'password')
    const address = field('Machine address (only for a key that covers one machine)', 'text', 'my-robot-main.abc123.viam.cloud')
    address.input.value = readPref('viam.address', '')
    if (this.signedIn) id.input.placeholder = key.input.placeholder = 'Leave empty to keep the current key'
    const fields = node('div', '', 'platformio-fields')
    fields.append(id.wrapper, key.wrapper)
    const status = node('p', problem || this.keyProblem, 'platformio-status')
    status.setAttribute('role', 'status')
    const submit = node('button', 'Continue', 'plain-action platformio-primary')
    const controls = node('div', '', 'platformio-actions')
    controls.append(submit)
    if (this.signedIn) controls.append(button('Back', () => this.robots(), 'plain-action'))
    form.append(node('p', 'In Viam, open your machine’s Connect tab to find a key and the machine address. Pivot keeps the key in memory until it closes, and never writes it to a file or a log.', 'hint'),
      node('p', this.keySource === 'environment'
        ? 'Pivot is using the key from your environment variables, so leave both key boxes empty.'
        : this.keyProblem || this.signedIn ? 'Pivot reads VIAM_API_KEY_ID and VIAM_API_KEY from your environment variables when it starts.'
        : 'Pivot found no key in your environment variables. To skip this step next time, set VIAM_API_KEY_ID and VIAM_API_KEY for your account, then restart Pivot.', 'hint'),
      fields, address.wrapper, status, controls)
    panel.append(form)
    form.onsubmit = async event => {
      event.preventDefault()
      const typed = { keyId: id.input.value.trim(), key: key.input.value.trim() }
      const keep = this.signedIn && !typed.keyId && !typed.key, credentials = keep ? {} : typed
      const host = address.input.value.trim()
      if (!keep && (!typed.keyId || !typed.key)) { status.textContent = 'Enter both the key ID and the key.'; return }
      if (host) { this.confirm({ address: host }, host.split('.')[0], host, credentials); return }
      submit.disabled = true
      status.textContent = 'Looking for robots…'
      try {
        const found = await operation<{ machines: RobotMachine[]; truncated: boolean }>('machines', credentials)
        this.signedIn = true
        if (!panel.isConnected) return
        if (found.machines.length) this.choose(found)
        else status.textContent = 'This key works, but it can’t list robots. Enter the machine address too.'
      } catch (error) {
        if (panel.isConnected) status.textContent = error instanceof Error ? error.message : String(error)
      } finally { submit.disabled = false }
    }
    id.input.focus()
  }

  private async robots() {
    const panel = this.panel('Choose a robot')
    const status = node('p', 'Looking for robots…', 'platformio-status')
    status.setAttribute('role', 'status')
    panel.append(status)
    try {
      const found = await operation<{ machines: RobotMachine[]; truncated: boolean }>('machines')
      if (!panel.isConnected) return
      if (found.machines.length) this.choose(found)
      else this.signIn('This key can’t list robots. Enter the machine address too.')
    } catch (error) {
      if (panel.isConnected) this.signIn(error instanceof Error ? error.message : String(error))
    }
  }

  private choose({ machines, truncated }: { machines: RobotMachine[]; truncated: boolean }) {
    const panel = this.panel('Choose a robot')
    const search = node('input', '', 'query')
    search.placeholder = 'Filter ' + machines.length + ' robots…'
    search.setAttribute('aria-label', 'Filter robots')
    const list = node('div', '', 'viam-robots')
    const last = readPref('viam.last', '')
    const rank = (machine: RobotMachine) => (machine.id === last ? 0 : machine.online ? 1 : 2)
    machines.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.location.localeCompare(b.location))
    const draw = () => {
      const needle = search.value.trim().toLowerCase()
      const shown = machines.filter(item => (item.name + ' ' + item.location).toLowerCase().includes(needle))
      list.replaceChildren(...shown.map(machine => {
        const row = button('', () => this.confirm({ machineId: machine.id, name: machine.name }, machine.name, machine.id))
        const dot = node('i', '', 'dot')
        dot.dataset.stale = String(!machine.online)
        row.append(dot, node('span', machine.name), node('small', machine.location + ' · ' +
          (machine.online ? 'online' : machine.online === null ? 'status unknown' : offline(machine.offlineSeconds))))
        return row
      }))
      if (!shown.length) list.append(node('p', 'No robots match.', 'hint'))
    }
    search.oninput = draw
    draw()
    if (truncated) panel.append(node('p', 'Only the first ' + machines.length + ' robots are listed. Use a location key for a shorter list.', 'hint'))
    if (this.keySource === 'environment') panel.append(node('p', 'Using the key from your environment variables.', 'hint'))
    const controls = node('div', '', 'platformio-actions')
    controls.append(button('Refresh', () => this.robots(), 'plain-action'),
      button('Use another key', async () => { await operation('forget'); this.signedIn = false; await this.poll(); this.signIn() }, 'plain-action'))
    panel.append(search, list, controls)
    search.focus()
  }

  /** Viam can't always tell whether hardware is attached, so the user says it once for each robot. */
  private confirm(target: { address: string } | { machineId: string; name: string }, name: string, id: string, credentials: object = {}) {
    const panel = this.panel('Connect to ' + name)
    const known = readPref<RobotWorld | ''>('viam.world.' + id, '')
    const status = node('p', '', 'platformio-status')
    status.setAttribute('role', 'status')
    const choices = node('fieldset', '', 'viam-world')
    choices.append(node('legend', 'Is this a real or a simulated robot?'))
    for (const world of ['real', 'simulated'] as const) {
      const label = node('label'), input = node('input')
      input.type = 'radio'
      input.name = 'viam-world'
      input.value = world
      input.checked = known === world
      input.onchange = () => { submit.disabled = false }
      label.append(input, worldLabel(world))
      choices.append(label)
    }
    const submit = button('Connect read-only', async () => {
      const world = choices.querySelector<HTMLInputElement>('input:checked')?.value as RobotWorld
      submit.disabled = true
      try {
        await operation('connect', { ...target, ...credentials, world, folder: this.folder })
      } catch (error) {
        submit.disabled = false
        if (panel.isConnected) status.textContent = error instanceof Error ? error.message : String(error)
        else report(error)
        return
      }
      pref('viam.world.' + id, world)
      pref('viam.last', id)
      if ('address' in target) pref('viam.address', target.address)
      this.cursor = 0
      if (dialog.open && panel.isConnected) close()
      this.actions.view()
      await this.poll()
    }, 'plain-action platformio-primary')
    submit.disabled = !known
    const controls = node('div', '', 'platformio-actions')
    controls.append(submit, button('Back', () => 'address' in target ? this.signIn() : this.robots(), 'plain-action'))
    panel.append(choices, node('p', 'Pivot reads joints, gripper opening, and logs. It never sends a command that moves the robot.', 'hint'), status, controls)
    ;(known ? submit : choices.querySelector('input')!).focus()
  }
}

function offline(seconds?: number) {
  if (!seconds) return 'offline'
  const [amount, unit] = seconds < 3600 ? [seconds / 60, 'min'] : seconds < 172_800 ? [seconds / 3600, 'h'] : [seconds / 86_400, 'days']
  return 'offline for ' + Math.max(1, Math.round(amount)) + ' ' + unit
}
