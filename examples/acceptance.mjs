// Run the actual acceptance CLI on a disposable two-file project. No model or reviewer is invoked.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../skills/verification-before-completion/scripts/acceptance.mjs', import.meta.url))
const cwd = mkdtempSync(join(tmpdir(), 'aria-check-'))
const env = { ...process.env }
for (const name of Object.keys(env)) if (/^GIT_|^ARIA_PROJECT_/i.test(name)) delete env[name]
const write = (file, contents) => writeFileSync(join(cwd, file), contents)
const task = 'SUM-1'

function run(action, expected) {
  const subject = action === 'plan' ? 'acceptance.json' : task
  const p = spawnSync(process.execPath, [cli, action, subject, '--json'], {cwd, env, encoding: 'utf8'})
  if (p.error) throw p.error
  assert.equal(p.status, action === 'plan' ? 0 : 2, p.stderr || p.stdout)
  const result = JSON.parse(p.stdout)
  assert.equal(result.status, expected)
  assert.equal(result.ready, false)
  return result
}

try {
  execFileSync('git', ['init', '-q'], {cwd, env})
  write('acceptance.json', JSON.stringify({
    task,
    requirements: [{id: 'EMPTY', expected: 'sum([]) returns the number 0', files: ['sum.cjs']}],
    checks: [{
      id: 'unit', argv: ['node', 'verify.cjs'], files: ['verify.cjs'],
      cases: [{id: 'ZERO', requirement: 'EMPTY', expected: '0', actions: ['CALLED']}]
    }]
  }))
  run('plan', 'unchecked')
  write('sum.cjs', 'module.exports = xs => xs.reduce((a, b) => a + b, 0)\n')
  write('verify.cjs', `
    const sum = require('./sum.cjs')
    const actual = sum([])
    const { ARIA_PROJECT_REPORT_PATH, ARIA_PROJECT_VERIFICATION_ID, ARIA_PROJECT_CANDIDATE_DIGEST } = process.env
    require('node:fs').writeFileSync(ARIA_PROJECT_REPORT_PATH, JSON.stringify({
      schema_version: 1,
      verification_id: ARIA_PROJECT_VERIFICATION_ID,
      candidate_digest: ARIA_PROJECT_CANDIDATE_DIGEST,
      cases: [{id: 'ZERO', status: actual === 0 ? 'passed' : 'failed', actual: String(actual), actions: ['CALLED']}]
    }))
    require('node:assert/strict').equal(actual, 0)
  `)
  const green = run('check', 'needs_review')
  assert.equal(green.rows[0].checks[0].actual, '0')
  console.log('sum([]) returned 0  →', green.status)

  // Remove the initial value so that an empty array triggers a real TypeError.
  write('sum.cjs', 'module.exports = xs => xs.reduce((a, b) => a + b)\n')
  console.log('Changed sum.cjs     →', run('status', 'stale').status)
  const broken = run('check', 'blocked')
  assert.equal(broken.rows[0].status, 'failed')
  console.log('Re-ran the test     →', broken.status)
} finally {
  rmSync(cwd, {force: true, recursive: true})
}
