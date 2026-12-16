// Research review aid. No timing, provider calls or production imports.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

type Pair = { before: number, after: number, order: 'AB'|'BA', sameResult: boolean,
  recoveryPassed: boolean, withinBudget: boolean }
type Study = { metric: string, preregistration: string, baseline: string, candidate: string,
  plannedPairs: number, minGain: number, maxP95Ratio: number, pairs: Pair[] }

function review(s: Study) {
  for (const key of [s.metric, s.preregistration, s.baseline, s.candidate])
    assert(typeof key === 'string' && key.trim())
  assert.notEqual(s.baseline, s.candidate)
  const n = s.pairs.length
  assert(Array.isArray(s.pairs) && n === s.plannedPairs && n >= 20 && n <= 10000)
  assert(Number.isFinite(s.minGain) && s.minGain > 0 && s.minGain < 1)
  assert(Number.isFinite(s.maxP95Ratio) && s.maxP95Ratio > 0 && s.maxP95Ratio <= 1)
  for (const p of s.pairs) {
    assert(Number.isFinite(p.before) && p.before > 0 && Number.isFinite(p.after) && p.after >= 0)
    assert(['AB','BA'].includes(p.order))
    assert(p.sameResult === true && p.recoveryPassed === true && p.withinBudget === true)
  }
  const ab = s.pairs.filter(p => p.order === 'AB').length
  assert(Math.abs(n - 2 * ab) <= 1, 'counterbalance the order')
  const quantile = (key: 'before'|'after', q: number) =>
    s.pairs.map(p => p[key]).sort((a,b) => a-b)[Math.ceil(q*n)-1]
  const wins = s.pairs.filter(p => p.after < p.before * (1-s.minGain) - Number.EPSILON * p.before).length
  // Count the exact binomial upper tail under p = 1/2, including ties as non-wins.
  let term = 1n, tail = 0n
  for (let i=0; i<=n-wins; i++) {
    tail += term
    term = term * BigInt(n-i) / BigInt(i+1)
  }
  const total = 1n << BigInt(n)
  const p95 = [quantile('before',.95), quantile('after',.95)]
  return { n, wins, pUpperRoundedUp: Number((tail*100000000n + total-1n)/total)/1e8,
    p50: [quantile('before',.5), quantile('after',.5)], p95,
    pass: tail * 20n <= total && p95[1] <= s.maxP95Ratio * p95[0] }
}

if (process.argv[2] === '--test') {
  const study: Study = {metric:'synthetic units', preregistration:'test only', baseline:'a', candidate:'b',
    plannedPairs:20, minGain:.1, maxP95Ratio:1, pairs:Array.from({length:20}, (_,i) =>
      ({before:100, after:80, order:i%2 ? 'AB':'BA', sameResult:true, recoveryPassed:true, withinBudget:true}))}
  assert(review(study).pass)
  assert.equal(review(study).pUpperRoundedUp, .00000096)
  for (const p of study.pairs.slice(0,5)) p.after = 90
  assert(review(study).pass) // 15/20
  study.pairs[5].after = 90
  assert(!review(study).pass) // 14/20
  study.pairs[5].after = 80
  study.pairs[0].after = study.pairs[1].after = 110
  assert(!review(study).pass)
  for (const patch of [{before:0},{after:NaN},{sameResult:false},{withinBudget:false},{recoveryPassed:false}])
    assert.throws(() => review({...study,pairs:[{...study.pairs[0],...patch},...study.pairs.slice(1)]}))
  assert.throws(() => review({...study,plannedPairs:21}))
  assert.throws(() => review({...study,pairs:study.pairs.map(p=>({...p,order:'AB'}))}))
  console.log('Synthetic proof checks passed. No performance result.')
} else {
  const result = review(JSON.parse(readFileSync(process.argv[2],'utf8')))
  console.log(JSON.stringify(result))
  if (!result.pass) process.exitCode = 1
}
