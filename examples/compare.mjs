// Recompute the published counts from the seven non-sensitive columns of runs.csv.
import { readFileSync, readdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'

const skills = readdirSync(new URL('../skills/', import.meta.url), {withFileTypes: true})
  .filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
assert.equal(skills.length, 15)
const series = {A: ['field'], B: ['repeat1', 'repeat2'], C: ['final1', 'final2']}
const arms = ['clean', 'superpowers', 'aria']
const [header, ...lines] = readFileSync(new URL('./runs.csv', import.meta.url), 'utf8').trim().split(/\r?\n/)
assert.equal(header, 'round,id,arm,ok,questions,ms,tokens')
const records = new Map()
for (const line of lines) {
  const values = line.split(',')
  assert.equal(values.length, 7)
  const [round, id, arm, ok, questions, ms, tokens] = values
  const key = [round, id, arm].join('/')
  assert.match(ok, /^[01]$/)
  for (const n of [questions, ms, tokens]) assert.match(n, /^\d+$/)
  assert(!records.has(key), 'Duplicate row ' + key)
  records.set(key, {ok: +ok, questions: +questions, ms: +ms, tokens: +tokens})
}
assert.equal(records.size, 225)
for (const [label, rounds] of Object.entries(series)) {
  const rows = arms.map(arm => {
    const trials = rounds.flatMap(round => skills.map(id => {
      const key = [round, id, arm].join('/')
      assert(records.has(key), 'Missing row ' + key)
      return records.get(key)
    }))
    const sum = name => trials.reduce((total, trial) => total + trial[name], 0)
    return {arm, correct: sum('ok') + '/' + trials.length, tokens: sum('tokens'),
      questions: sum('questions'), meanSeconds: (sum('ms') / trials.length / 1000).toFixed(2)}
  })
  console.log('Series ' + label)
  console.table(rows)
  if (label === 'C') for (const row of rows.slice(0, 2)) {
    const delta = rows[2].tokens - row.tokens
    console.log('ARIA minus ' + row.arm, delta, 'tokens (' + (100 * delta / row.tokens).toFixed(1) + '%)')
  }
}
