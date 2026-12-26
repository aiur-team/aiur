import type { Invocation } from '../src/access.ts'

// Drive a GitHub broker through one lost edit with delayed readers. The broker
// under test is supplied by an adapter. GitHub, time and storage are simulated.
export type Read = {
  host: string, account: string, repo: string, issue: number
  purpose: Exclude<Invocation['purpose'], 'write'>, maxAgeMs?: number
}
export type Answer =
  | { kind: 'ok', revision: string, validatedAtMs: number, source: 'live' | 'cached' }
  // What GitHub shows while an edit may still change it. Nothing may rely on it.
  | { kind: 'uncertain', revision: string }
  | { kind: 'deny' | 'unavailable' }
export interface Broker {
  read(read: Read): Promise<Answer>
  edit(target: Omit<Read, 'purpose' | 'maxAgeMs'>): Promise<'ok' | 'refused' | 'uncertain'>
  // Look for proof of each uncertain edit with an authorized live read.
  reconcile(target: Omit<Read, 'purpose' | 'maxAgeMs'>): Promise<'settled' | 'uncertain'>
}
export type Call = { host: string, account: string, endpoint: string, method: 'GET' | 'PATCH', etag?: string, edit?: string }
// A body names the edits it contains. This stands for whatever proof the live broker can read back.
export type Reply = { status: 200, revision: string, edits: readonly string[] } | { status: 304 | 404 | 422 | 502 }
export type Host = {
  now(): number
  // Current access on this host. It can change while a request is in flight.
  allowed(account: string): boolean
  gh(call: Call): Promise<Reply>
  // One durable text value, shared by every process that uses this broker.
  store: { load(): string | undefined, save(text: string): void }
}

const settle = () => new Promise<void>(resolve => setImmediate(resolve))

function simulate() {
  let nowMs = 0, saved: string | undefined, sent: string | undefined, holding = false
  const revoked = new Set<string>(), texts = new Map<string, { revision: string, edits: readonly string[] }>()
  const text = (at: string) => texts.get(at) ?? { revision: 'A', edits: [] }
  const calls: Call[] = [], held: { release(late?: 'body' | '304'): Promise<void>, land(): void, fail(status?: 422 | 502): Promise<void> }[] = []
  const host: Host = {
    now: () => nowMs,
    allowed: account => !revoked.has(account),
    store: { load: () => saved, save: text => { saved = text } },
    gh(call) {
      calls.push(call)
      const at = call.host + ' ' + call.endpoint
      if (call.method === 'PATCH') sent = saved
      // A read captures its answer on arrival, so a delayed reply can be old.
      const seen = text(at)
      const { promise, resolve, reject } = Promise.withResolvers<Reply>()
      const land = () => { texts.set(at, { revision: 'B', edits: [...text(at).edits, call.edit ?? ''] }) }
      const answer = (late: 'body' | '304' = 'body') => {
        if (call.method === 'PATCH') land()
        resolve(late === '304' && call.etag === seen.revision ? { status: 304 } : { status: 200, ...(call.method === 'PATCH' ? text(at) : seen) })
      }
      if (!holding) answer()
      else held.push({ land,
        release: async late => { answer(late); await settle() },
        // Without a status the reply is lost. That says nothing about whether the edit landed.
        fail: async status => { if (status) resolve({ status }); else reject(new Error('connection lost')); await settle() } })
      return promise
    },
  }
  return {
    host, calls, revoke: (account: string) => { revoked.add(account) },
    at: (ms: number) => { nowMs = ms },
    // Someone else changes the text.
    change(call: { host: string, endpoint: string }, revision: string) {
      const at = call.host + ' ' + call.endpoint
      texts.set(at, { ...text(at), revision })
    },
    // The broker stops while it sends an edit. Only what it had saved by then remains.
    stoppedWhileSending(): Host {
      let copy = sent
      return { ...host, store: { load: () => copy, save: next => { copy = next } } }
    },
    // Start work whose GitHub call stays blocked, and return the pending result.
    async hold<T>(start: () => T) {
      const first = held.length
      holding = true
      const result = start()
      await settle()
      holding = false
      return { result, blocked: held.slice(first) }
    },
  }
}

export async function raceEdit(open: (host: Host) => Broker, { oldReply, late, lands }: {
  // Release the delayed reads before the restart or after the edit is reconciled.
  oldReply: 'beforeRestart' | 'afterReconcile', late: 'body' | '304'
  // The edit changes GitHub before its reply is lost, or only after the restart.
  lands: 'beforeLoss' | 'afterRestart'
}) {
  const failures: string[] = []
  const check = (ok: boolean, failure: string) => { if (!ok) failures.push(failure) }
  const sim = simulate(), { calls } = sim
  const target = { host: 'github.com', account: 'team', repo: 'o/r', issue: 7 }
  const read = (more: Partial<Read> = {}): Read => ({ ...target, purpose: 'refresh', ...more })
  const shown = async (broker: Broker, more: Partial<Read> = {}) => {
    const answer = await broker.read(read({ purpose: 'display', ...more }))
    return answer.kind === 'ok' ? answer.revision : answer.kind
  }
  const cost = async (run: () => Promise<unknown>) => {
    const before = calls.length
    await run()
    return calls.length - before
  }
  const first = open(sim.host)

  check(await cost(() => first.read(read({ purpose: 'display' }))) === 0, 'a passive miss called GitHub')
  const pair = await sim.hold(() => Promise.all([first.read(read()), first.read(read())]))
  check(pair.blocked.length === 1, 'identical refreshes did not share one call')
  for (const { release } of pair.blocked) await release()
  for (const answer of await pair.result)
    check(answer.kind === 'ok' && answer.revision === 'A' && answer.validatedAtMs === 0, 'a shared refresh lost its result or date')
  check(await shown(first) === 'A', 'a permitted snapshot was not reusable')
  check(await shown(first, { account: 'other' }) === 'unavailable', 'one account saw the saved answer of another')
  check(await shown(first, { host: 'ghe.example' }) === 'unavailable', 'one host saw the saved answer of another')

  for (const issue of [8, 9]) await first.read(read({ issue }))
  sim.at(29_000)
  check(await cost(() => first.read(read({ issue: 8 }))) === 0, 'an answer aged 29 seconds was not reused')
  check(await cost(() => first.read(read({ issue: 8, maxAgeMs: 5_000 }))) === 1, 'a five second limit was ignored')
  sim.at(30_000)
  check(await cost(() => first.read(read({ issue: 9 }))) === 1, 'an answer aged 30 seconds was reused')

  // Two reads capture revision A. One starts before the edit, one during it.
  const old = await sim.hold(() => first.read(read()))
  const edit = await sim.hold(() => first.edit(target))
  const during = await sim.hold(() => first.read(read()))
  check(await shown(open(sim.stoppedWhileSending())) === 'unavailable', 'an edit was sent before its fence was saved')
  if (lands === 'beforeLoss') for (const { land } of edit.blocked) land()
  for (const { fail } of edit.blocked) await fail()
  check(await edit.result === 'uncertain', 'a lost edit reply was reported as settled')
  const releaseOld = async () => {
    for (const { release } of [...old.blocked, ...during.blocked]) await release(late)
    await Promise.all([old.result, during.result])
  }
  if (oldReply === 'beforeRestart') {
    await releaseOld()
    check(await shown(first) === 'unavailable', 'an old reply was saved during an unresolved edit')
  }
  const second = open(sim.host)
  check(await shown(second) === 'unavailable', 'a restart made an unresolved answer reusable')
  for (const purpose of ['refresh', 'decision'] as const)
    check((await second.read(read({ purpose }))).kind === 'uncertain', 'a ' + purpose + ' relied on an unresolved edit')
  check((await second.read(read({ account: 'other' }))).kind === 'uncertain', 'another account relied on an unresolved edit')
  check(await cost(() => second.read(read({ issue: 9 }))) === 0 && await shown(second, { issue: 8 }) === 'A', 'an unresolved edit blocked another issue')
  check(await shown(second) === 'unavailable', 'a read settled the edit without reconciliation')

  const lost = await sim.hold(() => second.reconcile(target))
  for (const { fail } of lost.blocked) await fail()
  check(await lost.result === 'uncertain' && await shown(second) === 'unavailable', 'a lost read settled the edit')
  if (lands === 'afterRestart') {
    // The old text, the wanted text written by someone else, and an unrelated text. None contains this edit.
    for (const [revision, failure] of [['A', 'the old text'], ['B', 'an equal text'], ['C', 'an unrelated change']] as const) {
      sim.change({ host: target.host, endpoint: 'repos/o/r/issues/7' }, revision)
      const outcome = await second.reconcile(target)
      await second.read(read())
      check(outcome === 'uncertain' && await shown(second) === 'unavailable', failure + ' settled the edit')
    }
    for (const { land } of edit.blocked) land()
    check(await shown(second) === 'unavailable', 'a copy from before the edit was reused after it landed')
  }
  check(await second.reconcile(target) === 'settled', 'proof of the edit did not settle it')
  if (oldReply === 'afterReconcile') await releaseOld()
  check(await shown(second) === 'unavailable', 'an old reply survived the edit')
  const fresh = await second.read(read())
  check(fresh.kind === 'ok' && fresh.revision === 'B', 'the next refresh did not return the edit')
  check(await shown(second) === 'B', 'the settled answer never became reusable')
  check(await cost(() => second.read(read({ purpose: 'decision' }))) === 1, 'a decision reused a saved answer')

  // The same overlap when the edit reply arrives. Release the read after the edit completes.
  const normal = await sim.hold(() => second.edit({ ...target, issue: 10 }))
  const overlap = await sim.hold(() => second.read(read({ issue: 10 })))
  for (const { release } of normal.blocked) await release()
  check(await normal.result === 'ok', 'a completed edit was not reported as settled')
  for (const { release } of overlap.blocked) await release(late)
  await overlap.result
  check(await shown(second, { issue: 10 }) !== 'A', 'a read during an edit survived its normal completion')
  const next = await second.read(read({ issue: 10 }))
  check(next.kind === 'ok' && next.revision === 'B', 'the refresh after a completed edit did not return it')

  // GitHub refuses this edit, or fails without saying whether it was applied.
  for (const [issue, status, outcome] of [[11, 422, 'refused'], [12, 502, 'uncertain']] as const) {
    await second.read(read({ issue }))
    const failed = await sim.hold(() => second.edit({ ...target, issue }))
    for (const { fail } of failed.blocked) await fail(status)
    check(await failed.result === outcome, 'a reply with status ' + status + ' was not reported as ' + outcome)
    check(await shown(second, { issue }) === 'unavailable', 'an edit without success kept the copy from before it')
    await second.read(read({ issue }))
    check(await shown(second, { issue }) === (status === 422 ? 'A' : 'unavailable'), 'a reply with status ' + status + ' left the wrong fence')
  }

  // Two edits of one issue. Proof of the first says nothing about the second.
  const pairOfEdits = await sim.hold(() => [1, 2].map(() => second.edit({ ...target, issue: 13 })))
  for (const [i, { land, fail }] of pairOfEdits.blocked.entries()) { if (i === 0) land(); await fail() }
  check(await second.reconcile({ ...target, issue: 13 }) === 'uncertain', 'proof of one edit settled another')
  await second.read(read({ issue: 13 }))
  check(await shown(second, { issue: 13 }) === 'unavailable', 'proof of one edit released the fence of another')
  pairOfEdits.blocked[1]?.land()
  check(await second.reconcile({ ...target, issue: 13 }) === 'settled', 'the last proven edit did not settle')

  // Access ends while a matching validator is still in flight.
  sim.at(60_000)
  const pending = await sim.hold(() => second.read(read()))
  sim.revoke('team')
  for (const { release } of pending.blocked) await release('304')
  check((await pending.result).kind !== 'ok', 'a revoked reader received a pending answer')
  check(await shown(second) === 'deny', 'a revoked reader kept a saved answer')
  check(await cost(() => second.read(read())) === 0 && await cost(() => second.reconcile(target)) === 0, 'a revoked reader reached GitHub')
  const other = await second.read(read({ account: 'other' }))
  check(other.kind === 'ok' && other.revision === 'B' && calls.at(-1)?.account === 'other', 'another account lost its own access')
  return { failures: [...new Set(failures)], calls: calls.length }
}
