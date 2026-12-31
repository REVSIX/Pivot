import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { existsSync, accessSync, constants } from 'node:fs'
import { spawnSync } from 'node:child_process'

export const base = fileURLToPath(new URL('../', import.meta.url))
export const editorHome = path.join(base, '.pivot', 'editor')
export const profile = path.join(base, 'editor', 'init.lua')
export function executable(name, override) {
  const suffix = process.platform === 'win32' ? '.exe' : ''
  const paths = override
    ? [override]
    : (process.env.PATH || '')
        .split(path.delimiter)
        .filter(path.isAbsolute)
        .map((dir) => path.join(dir, name + suffix))
  for (const item of paths.filter(path.isAbsolute)) {
    try {
      accessSync(item, constants.X_OK)
      return item
    } catch {}
  }
}
export function nvimPath() {
  const portable = path.join(base, '.pivot/bin/nvim-win64/bin/nvim.exe')
  return executable('nvim', process.env.PIVOT_NVIM || (existsSync(portable) ? portable : undefined))
}
const minPython = [3, 10]
function probePython(bin) {
  const result = spawnSync(bin, ['-I', '-c', 'import sys; print(sys.version_info[0], sys.version_info[1])'], {
    encoding: 'utf8',
    timeout: 10000,
  })
  const match = result.status === 0 && /^(\d+) (\d+)/.exec(result.stdout)
  return match ? [Number(match[1]), Number(match[2])] : undefined
}
// Returns { path, source, skipped }. Order: PIVOT_PYTHON (no fallback when set), the project .venv,
// then python and python3 on PATH. Each candidate must run and report Python 3.10 or newer.
export function choosePython({
  override = process.env.PIVOT_PYTHON,
  venv = path.join(base, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python'),
  dirs = (process.env.PATH || '').split(path.delimiter).filter(path.isAbsolute),
  suffix = process.platform === 'win32' ? '.exe' : '',
  probe = probePython,
} = {}) {
  const skipped = []
  const check = (bin) => {
    try {
      accessSync(bin, constants.X_OK)
    } catch {
      return 'not an executable file'
    }
    const version = probe(bin)
    if (!version) return 'did not run as Python (Windows Store placeholder or broken install)'
    if (version[0] !== minPython[0] || version[1] < minPython[1]) {
      return `Python ${version.join('.')} is older than ${minPython.join('.')}`
    }
  }
  if (override) {
    const why = check(override)
    if (why) skipped.push({ path: override, why })
    return { path: why ? undefined : override, source: 'PIVOT_PYTHON', skipped }
  }
  if (existsSync(venv)) {
    const why = check(venv)
    if (!why) return { path: venv, source: 'project .venv', skipped }
    skipped.push({ path: venv, why })
  }
  for (const name of ['python', 'python3']) {
    for (const dir of dirs) {
      const bin = path.join(dir, name + suffix)
      if (!existsSync(bin)) continue
      const why = check(bin)
      if (!why) return { path: bin, source: `PATH (${name})`, skipped }
      skipped.push({ path: bin, why })
    }
  }
  return { path: undefined, source: undefined, skipped }
}
export function pythonPath() {
  return choosePython().path
}
export function editorEnv() {
  const index = Number(process.env.GIT_CONFIG_COUNT || 0)
  const localGit = path.join(base, '.pivot/bin/lazygit')
  return {
    ...process.env,
    PIVOT_EDITOR: editorHome,
    NVIM_APPNAME: 'pivot',
    PATH: existsSync(path.join(localGit, 'lazygit.exe'))
      ? localGit + path.delimiter + process.env.PATH
      : process.env.PATH,
    GIT_CONFIG_COUNT: String(index + 1),
    ['GIT_CONFIG_KEY_' + index]: 'core.longpaths',
    ['GIT_CONFIG_VALUE_' + index]: 'true',
    XDG_CONFIG_HOME: path.join(editorHome, 'config'),
    XDG_DATA_HOME: path.join(editorHome, 'data'),
    XDG_STATE_HOME: path.join(editorHome, 'state'),
    XDG_CACHE_HOME: path.join(editorHome, 'cache'),
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
  }
}
