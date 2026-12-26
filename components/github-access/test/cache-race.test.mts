import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyRead } from '../src/access.ts'
import { raceEdit, type Answer, type Broker, type Host, type Read, type Reply } from './cache-race.mts'

type Entry = { revision: string, validatedAtMs: number, generation: number }
type Saved = { entries: Record<string, Entry>, generations: Record<string, number>, pending: Record<string, string[]>, edits: number }
type Fault = 'passiveFetch' | 'noSharing' | 'mixAccounts' | 'mixHosts' | 'inclusiveAge' | 'ignoreLimit' | 'forgetEdit' |
  'anyGeneration' | 'noSettlement' | 'cachedDecision' | 'lateAccess' | 'neverSave' | 'reuseUnresolved' | 'revive304' | 'noFence' | 'wrongDate' |
  'assumeSettled' | 'ignoreAccess' | 'quietSuccess' | 'sendFirst' | 'anyRead' | 'changedText' | 'equalText' | 'lostRead' | 'trustUnresolved' |
  'fenceEverything' | 'fenceOneAccount' | 'refusalUnknown' | 'failureRefused' | 'settleAll'

// A small reference broker. Each fault removes one protection from it.
function broker(host: Host, fault?: Fault): Broker {
  const load = (): Saved => JSON.parse(host.store.load() ?? '{"entries":{},"generations":{},"pending":{},"edits":0}')
  const change = (update: (saved: Saved) => void) => {
    const saved = load()
    update(saved)
    host.store.save(JSON.stringify(saved))
  }
  if (fault === 'forgetEdit') change(saved => { saved.pending = {} })
  const inflight = new Map<string, { startedMs: number, answer: Promise<Answer> }>()
  const resource = (r: Omit<Read, 'purpose'>) => JSON.stringify([fault === 'mixHosts' ? '' : r.host, r.repo, r.issue])
  const fenceOf = (r: Omit<Read, 'purpose'>) => fault === 'fenceEverything' ? '' : resource(r) + (fault === 'fenceOneAccount' ? r.account : '')
  const waiting = (saved: Saved, r: Omit<Read, 'purpose'>) => saved.pending[fenceOf(r)] ?? []
  const settle = (r: Omit<Read, 'purpose'>, done: readonly string[], advance: boolean) => change(saved => {
    if (advance) saved.generations[resource(r)] = (saved.generations[resource(r)] ?? 0) + 1
    saved.pending[fenceOf(r)] = fault === 'settleAll' ? [] : waiting(saved, r).filter(edit => !done.includes(edit))
  })

  const admit = (r: Read) => classifyRead({ repo: r.repo, visibilityRef: host.allowed(r.account) || fault === 'ignoreAccess' ? r.account : null,
    purpose: r.purpose, argv: ['api', 'repos/' + r.repo + '/issues/' + r.issue] })

  async function read(r: Read): Promise<Answer> {
    const plan = admit(r)
    if (plan.kind === 'deny') return { kind: 'deny' }
    const id = resource(r), key = JSON.stringify([id, fault === 'mixAccounts' ? '' : r.account])
    const saved = load(), generation = saved.generations[id] ?? 0, entry = saved.entries[key]
    const current = entry && entry.generation === generation && (!waiting(saved, r).length || fault === 'reuseUnresolved')
    const age = entry ? host.now() - entry.validatedAtMs : Infinity
    const cached = (): Answer => ({ kind: 'ok', revision: entry.revision, validatedAtMs: entry.validatedAtMs, source: 'cached' })
    if (plan.kind === 'snapshot') {
      if (current && age < 900_000) return cached()
      if (fault !== 'passiveFetch') return { kind: 'unavailable' }
    }
    const limit = Math.min(fault === 'ignoreLimit' ? Infinity : r.maxAgeMs ?? Infinity, 30_000)
    const shared = plan.kind !== 'independent' || fault === 'cachedDecision'
    if (shared && current && (age < limit || (fault === 'inclusiveAge' && age === limit))) return cached()
    const flight = JSON.stringify([key, generation]), joined = inflight.get(flight)
    if (shared && joined && host.now() - joined.startedMs < limit && fault !== 'noSharing') return joined.answer

    const startedMs = host.now() + (fault === 'wrongDate' ? 1 : 0)
    async function fetch(): Promise<Answer> {
      let reply: Reply
      try {
        reply = await host.gh({ host: r.host, account: r.account, method: 'GET',
          endpoint: 'repos/' + r.repo + '/issues/' + r.issue, ...(current ? { etag: entry.revision } : {}) })
      } catch { return { kind: 'unavailable' } }
      if (!host.allowed(r.account) && fault !== 'lateAccess') return { kind: 'deny' }
      const after = load(), latest = after.generations[id] ?? 0
      const same = latest === generation || fault === 'anyGeneration' || (fault === 'revive304' && reply.status === 304)
      const revision = reply.status === 200 ? reply.revision : reply.status === 304 && same ? entry?.revision : undefined
      if (!same || revision === undefined) return { kind: 'unavailable' }
      const open = waiting(after, r).length > 0
      if (shared && (!open || fault === 'revive304' || fault === 'reuseUnresolved') && fault !== 'neverSave')
        change(s => { s.entries[key] = { revision, validatedAtMs: startedMs, generation: latest } })
      return open && fault !== 'trustUnresolved' ? { kind: 'uncertain', revision } : { kind: 'ok', revision, validatedAtMs: startedMs, source: 'live' }
    }
    const answer = fetch()
    if (shared) {
      inflight.set(flight, { startedMs, answer })
      void answer.finally(() => { if (inflight.get(flight)?.answer === answer) inflight.delete(flight) })
    }
    return answer
  }

  return {
    read,
    async edit(target) {
      // Save the fence before sending, so a restart still knows about the edit.
      const edit = String(load().edits + 1)
      const fence = () => change(saved => {
        saved.edits++
        if (fault === 'noFence') return
        saved.generations[resource(target)] = (saved.generations[resource(target)] ?? 0) + 1
        saved.pending[fenceOf(target)] = [...waiting(saved, target), edit]
      })
      if (fault !== 'sendFirst') fence()
      const sent = host.gh({ host: target.host, account: target.account, method: 'PATCH', edit, endpoint: 'repos/' + target.repo + '/issues/' + target.issue })
      if (fault === 'sendFirst') fence()
      const status = await sent.then(reply => reply.status, () => undefined)
      const refused = (status === 422 && fault !== 'refusalUnknown') || (status === 502 && fault === 'failureRefused')
      if (status !== 200 && !refused) return fault === 'assumeSettled' ? 'ok' : 'uncertain'
      settle(target, [edit], fault !== 'quietSuccess')
      return refused ? 'refused' : 'ok'
    },
    async reconcile(target) {
      if (admit({ ...target, purpose: 'decision' }).kind === 'deny') return 'uncertain'
      const before = waiting(load(), target)
      const reply = await host.gh({ host: target.host, account: target.account, method: 'GET',
        endpoint: 'repos/' + target.repo + '/issues/' + target.issue }).catch(() => undefined)
      if (!host.allowed(target.account)) return 'uncertain'
      const assumed = fault === 'lostRead' ? !reply : reply?.status === 200 &&
        (fault === 'anyRead' || (fault === 'changedText' && reply.revision !== 'A') || (fault === 'equalText' && reply.revision === 'B'))
      // Only an answer that contains the edit proves it. The old text can mean that it is still on its way.
      const done = assumed ? before : reply?.status === 200 ? before.filter(edit => reply.edits.includes(edit)) : []
      if (done.length) settle(target, done, fault !== 'noSettlement')
      return waiting(load(), target).length ? 'uncertain' : 'settled'
    },
  }
}

const runs = (['beforeRestart', 'afterReconcile'] as const).flatMap(oldReply =>
  (['body', '304'] as const).flatMap(late => (['beforeLoss', 'afterRestart'] as const).map(lands => ({ oldReply, late, lands }))))

test('no delayed reply survives a lost edit, whether it landed before the loss or after the restart', async () => {
  for (const run of runs) assert.deepEqual(await raceEdit(broker, run), { failures: [], calls: run.lands === 'beforeLoss' ? 31 : 37 }, JSON.stringify(run))
})

test('each missing protection is named by the race', async () => {
  const expected: Record<Fault, string> = {
    passiveFetch: 'a passive miss called GitHub',
    noSharing: 'identical refreshes did not share one call',
    mixAccounts: 'one account saw the saved answer of another',
    mixHosts: 'one host saw the saved answer of another',
    inclusiveAge: 'an answer aged 30 seconds was reused',
    ignoreLimit: 'a five second limit was ignored',
    forgetEdit: 'a read settled the edit without reconciliation',
    anyGeneration: 'an old reply survived the edit',
    noSettlement: 'an old reply survived the edit',
    revive304: 'an old reply survived the edit',
    noFence: 'an old reply was saved during an unresolved edit',
    reuseUnresolved: 'a read settled the edit without reconciliation',
    cachedDecision: 'a decision reused a saved answer',
    lateAccess: 'a revoked reader received a pending answer',
    wrongDate: 'a shared refresh lost its result or date',
    assumeSettled: 'a lost edit reply was reported as settled',
    ignoreAccess: 'a revoked reader kept a saved answer',
    neverSave: 'the settled answer never became reusable',
    quietSuccess: 'a read during an edit survived its normal completion',
    sendFirst: 'an edit was sent before its fence was saved',
    anyRead: 'a copy from before the edit was reused after it landed',
    changedText: 'an unrelated change settled the edit',
    equalText: 'an equal text settled the edit',
    lostRead: 'a lost read settled the edit',
    trustUnresolved: 'a decision relied on an unresolved edit',
    fenceEverything: 'an unresolved edit blocked another issue',
    fenceOneAccount: 'another account relied on an unresolved edit',
    refusalUnknown: 'a reply with status 422 was not reported as refused',
    failureRefused: 'a reply with status 502 was not reported as uncertain',
    settleAll: 'proof of one edit settled another',
  }
  for (const [fault, failure] of Object.entries(expected)) {
    const found = new Set<string>()
    for (const run of runs) for (const f of (await raceEdit(host => broker(host, fault as Fault), run)).failures) found.add(f)
    assert.ok(found.has(failure), fault + ': ' + [...found].join('; '))
  }
})

test('an edit that settles normally is reusable only after a new read', async () => {
  let text: string | undefined, revision = 'A'
  const target = { host: 'github.com', account: 'team', repo: 'o/r', issue: 7 }
  const b = broker({ now: () => 0, allowed: () => true, store: { load: () => text, save: value => { text = value } },
    gh: async call => { if (call.method === 'PATCH') revision = 'B'; return { status: 200, revision, edits: [] } } })
  const show = async () => (await b.read({ ...target, purpose: 'display' })).kind
  await b.read({ ...target, purpose: 'refresh' })
  assert.equal(await show(), 'ok')
  assert.equal(await b.edit(target), 'ok')
  assert.equal(await show(), 'unavailable')
  await b.read({ ...target, purpose: 'refresh' })
  assert.equal(await show(), 'ok')
})
