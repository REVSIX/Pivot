import { stripVTControlCharacters } from 'node:util'

export interface SerialReading {
  name: string
  value: number
  unit: string
}

const MAX_LINE = 8192
const MAX_READINGS = 256
const number = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?'
const unit = '[A-Za-zµμ°%][A-Za-zµμ°%·/\\d^_-]{0,15}'
const labeled = new RegExp('^([A-Za-z_][\\w ./()%-]{0,77})\\s*[:=]\\s*(' + number + ')\\s*(' + unit + ')?$')
const cells = new RegExp('(Cell \\d+)\\s+(' + number + ')\\s*(V)(?=\\s|$)', 'g')

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function parseSerialLine(value: string): SerialReading[] {
  const line = stripVTControlCharacters(value).trim().replace(/^\d{2}:\d{2}:\d{2}\.\d+\s+>\s*/, '')
  const signals = new Map<string, SerialReading>()
  const add = (label: string, value: unknown, unit: unknown = '') => {
    const name = label.trim()
    if (!name || name.length > 89 || /[\x00-\x1f\x7f]/.test(name) ||
        typeof value !== 'number' || !Number.isFinite(value) ||
        typeof unit !== 'string' || unit.length > 24 || /[\x00-\x1f\x7f]/.test(unit)) return
    if (signals.size < MAX_READINGS || signals.has(name)) signals.set(name, { name, value, unit })
  }

  if (line.startsWith('{')) {
    try {
      const frame: unknown = JSON.parse(line)
      const visit = (name: string, item: unknown, depth: number) => {
        if (typeof item === 'number') add(name, item)
        else if (isObject(item) && depth < 6 && signals.size < MAX_READINGS) {
          if (typeof item.value === 'number' && Object.keys(item).every(key => key === 'value' || key === 'unit')) {
            add(name, item.value, item.unit)
          } else {
            for (const [key, child] of Object.entries(item)) visit(name ? name + '/' + key : key, child, depth + 1)
          }
        }
      }
      if (isObject(frame)) visit('', isObject(frame.signals) ? frame.signals : frame, 0)
    } catch {}
  } else if (line.startsWith('Cell ')) {
    for (const match of line.matchAll(cells)) add(match[1], Number(match[2]), match[3])
  } else {
    for (const field of line.split(/[,|\t]/)) {
      const match = labeled.exec(field.trim())
      if (match) add(match[1], Number(match[2]), match[3])
    }
  }
  return [...signals.values()]
}

export class SerialLines {
  private line = ''
  private oversized = false
  private readonly receive: (readings: SerialReading[]) => void

  constructor(receive: (readings: SerialReading[]) => void) {
    this.receive = receive
  }

  push(chunk: string) {
    const parts = chunk.split(/[\r\n]/)
    for (const [index, part] of parts.entries()) {
      if (!this.oversized && this.line.length + part.length <= MAX_LINE) this.line += part
      else {
        this.line = ''
        this.oversized = true
      }
      if (index === parts.length - 1) break
      if (this.line) {
        const readings = parseSerialLine(this.line)
        if (readings.length) this.receive(readings)
      }
      this.line = ''
      this.oversized = false
    }
  }
}
