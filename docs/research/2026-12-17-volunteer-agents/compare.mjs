// Research only. Run on the three hash-checked source files documented in OPTIONS.md.
// Evaluate only reviewed pure arithmetic, never a CLI, import tree, account or worker.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'

function read(file, digest) {
  const bytes = readFileSync(resolve(process.argv[2], file))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, file)
  return bytes.toString('utf8')
}
const ac = read('matipojo/agents-contributing/src/balance/decide.ts',
  '4202848db2e98f705f42db0a397c8c6bdc998fed71e3e2266da57a816772568e')
const cli = read('serg1210/swarm/src/cli.mjs',
  '13435bca3e25480baa2fe39a4a2a040cf37d1b485e6609ad447d7214c47a703a').split('\n')
const pace = read('serg1210/swarm/src/pacing.mjs',
  'adb979ee63f2b8c632b672680f08513afd23c0cb88c7098ca63ab179653a96c4')

const strip = s => s.replace(/^export /gm, '')
const options = { timeout: 1000, contextCodeGeneration: { strings: false, wasm: false } }
const decide = runInNewContext(strip(stripTypeScriptTypes(ac))+'\ndecide', {}, options)
const swarm = strip([pace, ...cli.slice(294,338), ...cli.slice(372,386)].join('\n'))
const {quotaDecision, guidedQuotaDecision} = runInNewContext(
  swarm+'\n({quotaDecision,guidedQuotaDecision})', {}, options)

const now = new Date('2026-12-17T12:00:00Z')
const cfg = {
  donate: ['subscription'],
  budget: { lead_hours: 48, margin_pct: 30, donate_fraction: 0.25, min_surplus_pct: 1 }
}
function observe(hours, week, short) {
  const stamp = h => new Date(+now + h*3600000)
  const window = (usage, h) => ({utilization:usage/100, resetsAt:stamp(h).toISOString()})
  const limits = week == null ? null : {
    weekly:window(week,hours), ...(short == null ? {} : { fiveHour:window(short,1) })
  }
  const reading = { windows: [
    {name:'seven_day', usedPct:week, resetsAt:stamp(hours)},
    ...(short == null ? [] : [{name:'five_hour', usedPct:short, resetsAt:stamp(1)}])
  ]}
  const balance = decide(cfg, reading, now)
  const regular = quotaDecision(limits, {reserve:0.30, pace:true, onlyIfExpiringHours:48, now})
  const guided = guidedQuotaDecision('codex', limits, {reserve:0.30}, now)
  return [balance.verdict, balance.donate_pct, regular.go, guided.go]
}
const cases = [
  ['ordinary', 24, 30, 20],
  ['no measured use', 24, null, null],
  ['no short reading', 24, 30, null],
  ['five points left above reserve', 2, 65, 20],
  ['donation cap already used', 24, 40, 20],
  ['short reserve reached', 24, 30, 70],
  ['too early for the timer', 72, 30, 20],
  ['two minutes too early', 48+2/60, 30, 20]
]
const observed = [
  ['contribute', 10, true, true],
  ['contribute-until-limited', null, true, false],
  ['contribute', 10, true, false],
  ['contribute', 1.3, true, true],
  ['contribute', 7.5, true, true],
  ['skip', null, false, false],
  ['skip', null, false, true],
  ['contribute', 10, false, true]
]
for (const [i, [label, ...input]] of cases.entries()) {
  const results = observe(...input)
  assert.deepEqual(results, observed[i], label)
  console.log(label, ...results)
}

const first = observe(24,30,20)[1]
const second = observe(24,30+first,20)[1]
assert.deepEqual([first, second], [10, 7.5])
console.log('If both offers were spent:', first+second, 'percentage points')
