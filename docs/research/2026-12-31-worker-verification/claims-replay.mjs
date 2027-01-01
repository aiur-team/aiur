// replay.mjs TABLE SHARD SHARDS : run the installed @aiur/work-claims on every state and step that Explore.lean printed.
// The judge below is written from the promise and never reads the expected answer.
import assert from 'node:assert/strict'
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { claim } from '@aiur/work-claims/claim'
import { changeHolder } from '@aiur/work-claims/transfer'
import { commitEffect } from '@aiur/work-claims/commit'

const [file, shard, shards] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])]
const req = (op, work, holder, gen, ttlMs, files, action, next) => ({ repoId: 'R', op: 'o' + op, workKey: 'w' + work, holder: 'h' + holder,
  expectedGeneration: String(gen), ttlMs, scopes: files.map(f => 'f' + f), action, ...(next && { nextHolder: 'h' + next }) })
const reqs = [req(1, 0, 1, 0, 2, [1], 'acquire'), req(1, 0, 1, 0, 1, [1], 'acquire'), req(2, 1, 2, 0, 2, [2, 1], 'acquire'), req(3, 0, 1, 1, 2, [1], 'renew'),
  req(4, 0, 1, 1, 2, [1], 'transfer', 2), req(5, 0, 1, 1, 2, [1], 'release'), req(6, 0, 2, 1, 2, [1], 'acquire'), req(7, 0, 2, 2, 2, [1], 'transfer', 1), req(3, 0, 1, 1, 1, [1], 'renew')]
const eff = (op, holder, gen) => ({ repoId: 'R', op: 'e' + op, workKey: 'w0', holder: 'h' + holder, generation: String(gen), scope: 'f1', place: undefined, digest: 'd1' })
const effs = [eff(1, 1, 1), eff(1, 2, 2), eff(2, 1, 3)]
const times = [NaN, 0, 1, 2, 3]
const events = [...reqs.flatMap(r => times.map(now => ({ r, now }))), ...effs.flatMap(e => times.map(now => ({ e, now, access: 'publish' }))),
  ...['history', 'denied', 'unknown'].flatMap(access => times.map(now => ({ e: effs[0], now, access })))]
const send = r => store => r.action === 'renew' || r.action === 'transfer' ? changeHolder(r, store) : claim(r, store)
const inputs = reqs.map(r => { // The private receipt text, taken from the package itself.
  const state = { leases: new Map(), receipts: new Map() }
  send(r)({ transact: (_, decide) => decide(state, 0) })
  return state.receipts.get(r.op).input
})
const result = x => { const [g, e] = x.split(':'); return e === undefined ? x : { generation: g, expiresAtMs: Number(e) } }
const code = x => typeof x === 'string' ? x : 'id' in x ? 'id' : x.generation + ':' + x.expiresAtMs
function build([obs, leases, receipts, saved]) {
  const claims = { leases: new Map(), receipts: new Map(), ...(obs !== null && { observedAtMs: obs }) }
  leases.forEach((l, w) => l && claims.leases.set('w' + w, { generation: String(l[0]), holder: 'h' + l[1], expiresAtMs: l[2], scopes: l[3].map(f => 'f' + f), children: new Map() }))
  receipts.forEach((r, i) => r && claims.receipts.set('o' + (i + 1), { input: inputs[r[0]], result: result(r[1]) }))
  return { claims, saved: new Map(saved.flatMap((e, i) => e === null ? [] : [['e' + (i + 1), effs[e]]])) }
}
// Canonical text of a real state in the notation of the table.
function text({ claims, saved }) {
  for (const l of claims.leases.values()) assert.equal(l.children.size, 0)
  assert.ok([...claims.leases.keys()].every(k => k === 'w0' || k === 'w1'))
  return JSON.stringify([claims.observedAtMs ?? null,
    ['w0', 'w1'].map(w => { const l = claims.leases.get(w); return l ? [Number(l.generation), Number(l.holder.slice(1)), l.expiresAtMs, l.scopes.map(s => Number(s.slice(1)))] : null }),
    [1, 2, 3, 4, 5, 6, 7].map(o => { const r = claims.receipts.get('o' + o); return r ? [inputs.indexOf(r.input), code(r.result)] : null }),
    [1, 2].map(o => { const e = saved.get('e' + o); return e ? effs.findIndex(x => JSON.stringify(x) === JSON.stringify(e, Object.keys(x))) : null })])
}
function judge(before, after, event, wrote) {
  const now = Number.isNaN(event.now) ? -1 : event.now, latest = Math.max(before.claims.observedAtMs ?? 0, now)
  if (wrote) {
    const l = before.claims.leases.get(event.e.workKey)
    if (l && BigInt(l.generation) > BigInt(event.e.generation)) return 'superseded write accepted'
    if (!l || l.generation !== event.e.generation || l.holder !== event.e.holder) return 'write without a grant accepted'
    if (latest >= l.expiresAtMs) return 'ended write accepted'
  }
  for (const [w, a] of before.claims.leases) {
    const b = after.claims.leases.get(w)
    if (!b || BigInt(b.generation) < BigInt(a.generation)) return 'generation went back'
    if (b.generation === a.generation && b.holder !== a.holder) return 'two holders of one generation'
    if (b.generation === a.generation && b.expiresAtMs > a.expiresAtMs && latest >= a.expiresAtMs) return 'ended lease revived'
  }
  const [a, b] = ['w0', 'w1'].map(w => after.claims.leases.get(w)), end = after.claims.observedAtMs ?? 0
  if (a && b && end < a.expiresAtMs && end < b.expiresAtMs) return 'shared file'
}
const rows = []
for await (const line of createInterface({ input: createReadStream(file) })) rows.push(line)
const states = rows.map(line => JSON.stringify(JSON.parse(line)[0]))
let checked = 0, different = 0, first, seenOutcomes = {}
const harm = {}
for (let i = shard; i < rows.length; i += shards) {
  const [s, edges] = JSON.parse(rows[i])
  assert.equal(edges.length, events.length)
  assert.equal(text(build(s)), states[i], 'import and export agree')
  events.forEach((event, j) => {
    const state = build(s), before = build(s)
    let writes = 0
    const answer = event.r ? send(event.r)({ transact: (_, decide) => decide(state.claims, event.now) })
      : commitEffect(event.e, { transactEffect: (_, decide) => decide({ claims: state.claims, nowMs: event.now, receipts: state.saved, access: event.access, write() { writes++ } }) })
    const [to, expected, staged] = edges[j]
    checked++
    const kind = (event.r?.action ?? 'commit') + ' ' + (/:/.test(code(answer)) ? 'granted' : code(answer) + (writes ? ' written' : ''))
    seenOutcomes[kind] = (seenOutcomes[kind] ?? 0) + 1
    const bad = judge(before, state, event, writes > 0)
    if (bad) harm[bad] ??= { state: s, event }
    if (code(answer) !== expected || writes !== staged || text(state) !== states[to]) {
      different++
      first ??= { state: s, event, answer: code(answer), writes, expected, staged }
    }
  })
}
console.log(JSON.stringify({ states: rows.length, shard: shard + '/' + shards, checked, different, harm: Object.keys(harm), outcomes: different ? undefined : seenOutcomes, first, example: Object.values(harm)[0] }))
process.exitCode = different || Object.keys(harm).length ? 3 : 0 // Node ends most crashes with 1. The driver also refuses any text on stderr.
