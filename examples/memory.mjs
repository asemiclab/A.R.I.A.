// Run from a clone of the main branch. All sample records live in a disposable Git project.
import { strict as assert } from 'node:assert'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ru = process.argv.includes('--ru')
const memory = fileURLToPath(new URL('../skills/using-aria/scripts/memory.mjs', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'aria-demo-'))
const env = { ...process.env }
// Never inherit the caller's repository (e.g. when launched from a Git hook).
for (const name of Object.keys(env)) if (/^GIT_/i.test(name)) delete env[name]
function run(command, data, expectedExit = 0) {
  const args = [memory, command]
  if (typeof data === 'string') args.push(data)
  const result = spawnSync(process.execPath, args, {
    cwd, env, encoding: 'utf8',
    input: typeof data === 'object' ? JSON.stringify(data) : undefined
  })
  if (result.error) throw result.error
  assert.equal(result.status, expectedExit, result.stderr || result.stdout)
  return JSON.parse(result.stdout)
}

try {
  execFileSync('git', ['init', '-q'], {cwd, env})
  const file = 'stock.txt'
  const stock = count => writeFileSync(join(cwd, file), count + '\n')
  stock(77)
  run('checkpoint', {
    id: 'T1', expectedRevision: 0, topic: 'stock', files: [file],
    stage: 'Stock verified', confirmation: 'Demo count of 77 units', next: 'Prepare the report'
  })
  const before = run('resume', 'T1')
  assert.equal(before.status, 'ready')
  console.log('77  →', before.status, ru ? ' •  Сверка актуальна' : ' •  Checkpoint still matches')

  stock(79)
  const after = run('resume', 'T1', 2)
  assert.equal(after.status, 'stale')
  assert.deepEqual(after.changed, [file])
  console.log('79  →', after.status, ru ? ' •  Изменился' : ' •  Changed file', after.changed[0])

  const format = {topic: 'report', key: 'format'}
  run('approve', { ...format, id: 'D1', value: 'CSV', reason: 'Spreadsheet import', approval: 'Demo fixture' })
  const check = run('check', {...format, value: 'JSON'}, 2)
  assert.equal(check.status, 'conflict')
  assert.equal(check.conflicts[0].value, 'CSV')
  console.log('CSV → JSON  →', check.status, ru ? ' •  Нужно согласовать смену формата' : ' •  Format change needs approval')
} finally {
  rmSync(cwd, {force: true, recursive: true})
}
