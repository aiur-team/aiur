// tests-deliveries.mts MODULE TABLE : replay the Lean table, then shuffle and repeat longer batches.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const { assess } = await import(pathToFileURL(resolve(process.argv[2])).href)
const need = { operation: 'run', environment: 'E1', kind: 'model', checkRef: 'C5' }
type Card = [id: number, order: number, producer: number, attempt: number, result: string, evidence: number, other?: true]
// Fresh objects on every delivery, so identity by reference can never stand in for equal content.
const row = ([id, order, producer, attempt, result, evidence, other]: Card) => ({
  observationId: id ? 'o' + id : '', id: { ...need }, digest: other ? 'D6' : 'D7', producer: producer ? 'p' + producer : '',
  attempt: attempt ? 'a' + attempt : '', ...(order && { order }), result, evidence: evidence ? 'e' + evidence : ' ' })
const reused: Card[] = [
  [1, 1, 1, 1, 'pass', 9], [1, 1, 1, 1, 'fail', 9], [1, 2, 1, 1, 'pass', 9], [1, 1, 1, 1, 'pass', 9, true],
  [2, 2, 1, 2, 'pass', 8], [2, 2, 1, 2, 'fail', 8], [2, 2, 1, 2, 'fail', 9], [2, 1, 1, 2, 'fail', 8], [2, 0, 1, 2, 'fail', 8], [2, 2, 1, 1, 'fail', 8],
  [3, 3, 1, 3, 'pass', 7], [3, 3, 1, 3, 'fail', 7], [3, 3, 1, 3, 'unknown', 7], [3, 3, 2, 1, 'pass', 7], [3, 3, 1, 3, 'pass', 8], [3, 3, 1, 3, 'pass', 0],
  [4, 1, 1, 1, 'fail', 6, true], [0, 1, 1, 4, 'pass', 5], [5, 1, 0, 4, 'pass', 5], [6, 1, 1, 0, 'pass', 5]]
const distinct: Card[] = [
  [1, 1, 1, 1, 'pass', 9], [2, 1, 1, 2, 'fail', 8], [3, 2, 1, 3, 'pass', 7], [4, 2, 1, 4, 'fail', 7], [5, 2, 1, 1, 'fail', 6], [6, 2, 2, 1, 'fail', 5],
  [7, 3, 1, 5, 'pass', 8], [8, 3, 1, 6, 'pass', 4], [9, 3, 1, 7, 'skipped', 3], [10, 0, 1, 8, 'fail', 2], [11, 4, 1, 9, 'pass', 0], [12, 4, 2, 9, 'fail', 1, true]]

// The verdict and the history, by content. Any other shape is a difference.
function run(deck: Card[], picks: number[]) {
  const report = assess({ digest: 'D7', required: [need], observations: picks.map(i => row(deck[i])) })
  if (report === 'invalid_evidence') return 'x'
  const found = ['passed', 'failed', 'unverified'].filter(k => report[k].length)
  assert(found.length === 1 && report[found[0]].length === 1)
  const names = deck.map(card => JSON.stringify(row(card)))
  return found[0][0] + ' ' + report.history.map((r: object) => names.indexOf(JSON.stringify(r))).join(' ')
}
let checked = 0, differences = 0, first = ''
function same(actual: string, expected: string, input: unknown) {
  checked++
  if (actual !== expected && ++differences === 1) first = JSON.stringify({ input, actual, expected })
}

const table = readFileSync(process.argv[3], 'utf8').split('\n').filter(l => /^(x|[pfu] [\d ]*)$/.test(l))
let at = 0
for (const deck of [reused, distinct]) {
  const all = deck.map((_, i) => i)
  let level: number[][] = [[]]
  for (let length = 0; length <= 4; length++) {
    for (const picks of level) same(run(deck, picks), table[at++], picks.map(i => row(deck[i])))
    if (length < 4) level = level.flatMap(p => all.map(i => [...p, i]))
  }
}
assert.equal(at, table.length)
assert.equal(checked, 168_421 + 22_621, 'incomplete domain')
console.log('exhaustive: ' + checked + ' comparisons, ' + differences + ' differences')

// A sample beyond the table. The implementation is compared with itself, so this shows only order and repetition.
let seed = 20261231
const random = (n: number) => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((seed ^ seed >>> 13) >>> 0) % n }
const sorted = (answer: string) => { const [v, ...h] = answer.split(' '); return [v, ...h.sort()].join(' ') }
const before = differences
let accepted = 0
for (let i = 0; i < 100_000; i++) {
  const deck = i % 4 ? distinct : reused
  const batch = [...new Set(Array.from({ length: 1 + random(8) }, () => random(deck.length)))]
  const again = [...batch, ...Array.from({ length: random(6) }, () => batch[random(batch.length)])]
  for (let j = again.length - 1; j > 0; j--) { const k = random(j + 1); [again[j], again[k]] = [again[k], again[j]] }
  const answer = run(deck, batch)
  if (answer !== 'x') accepted++
  same(sorted(run(deck, again)), sorted(answer), { batch, again })
}
console.log('sampled: 100000 shuffles with repeats, ' + accepted + ' accepted batches, ' + (differences - before) + ' differences')
// Node ends most crashes with 1, so a difference needs its own code. The driver also refuses any text on stderr.
if (differences) { console.log(first.slice(0, 1500)); process.exitCode = 3 }
