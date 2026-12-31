import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pythonPath } from '../scripts/runtime.mjs'

function fakePython(dir, name, version) {
  const file = path.join(dir, name)
  writeFileSync(file, `#!/bin/sh\necho "${version}"\n`)
  chmodSync(file, 0o755)
  return file
}

test('python lookup skips a Python 2 python and a broken python, then uses python3', { skip: process.platform === 'win32' }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pivot-python-'))
  const saved = { PATH: process.env.PATH, PIVOT_PYTHON: process.env.PIVOT_PYTHON }
  try {
    fakePython(dir, 'python', '2 7')
    const python3 = fakePython(dir, 'python3', '3 12')
    process.env.PATH = dir
    delete process.env.PIVOT_PYTHON
    assert.equal(pythonPath(), python3)
  } finally {
    process.env.PATH = saved.PATH
    if (saved.PIVOT_PYTHON === undefined) delete process.env.PIVOT_PYTHON
    else process.env.PIVOT_PYTHON = saved.PIVOT_PYTHON
    rmSync(dir, { recursive: true, force: true })
  }
})
