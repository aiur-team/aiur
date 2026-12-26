// docs/research/2026-12-15-aiur-v1-component-review/implementation/
// components/BO-74.md:49–67,103–105,136–215 and integration/VOICE.md:20–37.
// #9330–33, integration/reviews/66-78.md (V1-74). Provider names identify offline fixtures only.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-74',
  scope: 'Bind one host-selected operation per session. Translate media or an explicit account observation without changing the route or issuing a retry.',
  assumptions: [
    'The host authenticates route-specific consent and manual truncation support. An ID names one immutable session and turn on that port. Revocation retires that grant. A fresh request needs a new ID and current permission.',
    'The fixture grants A ElevenLabs speech, B ElevenLabs quota and B Realtime conversation. Native playback is an independent host grant. No implicit substitution.',
    'The host serializes the one submission before opening transport, disables hidden SDK retries and supplies trusted heard offsets and observation times.',
  ],
  invariants: [
    'Only a supported, consented operation opens a port. Neither an idle selection change nor a grant revoked before binding can replace the signed request. Late frames and lost replies never redirect or resubmit.',
    'No revisable final becomes a commit. Failed responses produce no audio. An interrupted turn stays retired and only a capable port gets a truncation offset.',
    'Keep fractional minutes distinct from whole characters. Only comparable units can imply a remaining balance. Never infer a charge from account usage.',
  ],
  progress: 'Recover an uncertain submission by checking the original session externally. A loss or revocation cannot block fresh authorized native speech.',
  exclusions: [
    'One submission per modeled operation. Live grants, transport behavior, actual credential isolation, session lookup and provider billing require separate checks.',
    'BO-72 settles text, BO-73 verifies silence, BO-75 owns the turn and BO-22 owns charges. No new connector or automatic route selection is implied.',
  ],
  tickets: {
    'V1-74-A': 'Validate the requested model, purpose, account and permission before a transport call.',
    'V1-74-B': 'Map Scribe finality, provider errors and Realtime interruption without trusting unconfirmed cancellation.',
    'V1-74-C': 'Return only a scoped, dated quota observation. Preserve unknowns, overage and units.',
    'V1-74-D': 'Pin the active operation across default changes and fence late frames after loss, revocation or removal.',
  },
} as const

type Provider = 'ElevenLabs' | 'Realtime' | 'native'
type Purpose = 'transcribe' | 'speak' | 'quota' | 'converse'
type Account = 'A' | 'B' | null
type Route = { provider: Provider, account: Account, model: 'studio' | 'live' | 'host' | null, purpose: Purpose, id: 1 | 2 }
type State = {
  selected: Route, bound: Route | null, phase: 'idle' | 'active' | 'unknown' | 'revoked' | 'complete',
  truncate: boolean, revoked: readonly Route[],
}
type Reading = { used: number | null, limit: number | null, unit: 'characters' | 'minutes', reset: number | null }
type Observation = {
  route: Route, observed: number, reading: Reading, compatible: boolean, stale: boolean,
  remaining: number | null, percent: number | null,
}
type Frame =
  | { kind: 'final_transcript' | 'final_transcript_with_timestamps' | 'committed_transcript', word: 'Oak' | 'Elm', stableID: boolean }
  | { kind: 'audio', success: boolean, bytes: 8 }
  | { kind: 'speech_started', heard: 137 }
  | { kind: 'quota_exceeded' | 'lost' | 'cancelledLocally' | 'revoke' }
  | { kind: 'quota', reading: Reading, at: number }
  | { kind: 'timeout', previous: Observation | null }
type Binding = { kind: 'bind', route: Route, consent: boolean, manualTruncation: boolean }
type Event = { kind: 'select', route: Route } | Binding
  | (Frame & { route: Route })
type Result = {
  state: State, effect: 'unconfigured' | 'unsupported' | 'denied' | 'submit' | 'ignore' | 'preview' | 'commit'
    | 'audio' | 'interrupt' | 'quota_exceeded' | 'error' | 'uncertain' | 'observation',
  destination?: Route, word?: string, bytes?: number, truncateMs?: number, observation?: Observation | null,
}

function initial(selected: Route): State {
  return { selected: { ...selected }, bound: null, phase: 'idle', truncate: false, revoked: [] }
}
function samePort(a: Route, b: Route): boolean {
  return a.provider === b.provider && a.account === b.account && a.model === b.model && a.purpose === b.purpose
}
const sameRequest = (a: Route, b: Route) => a.id === b.id && samePort(a, b)
function bind(s: State, grant: Binding): Result {
  if (s.phase !== 'idle') return { state: s, effect: 'ignore' }
  const { route: r, consent, manualTruncation: manual } = grant
  if (!sameRequest(s.selected, r) || s.revoked.some(old => sameRequest(old, r))) return { state: s, effect: 'denied' }
  if (r.provider !== 'native' && r.account === null) return { state: s, effect: 'unconfigured' }
  const supported = r.provider === 'ElevenLabs' ? r.model === 'studio' && r.purpose !== 'converse'
    : r.provider === 'Realtime' ? r.model === 'live' && r.purpose === 'converse'
      : r.model === 'host' && r.purpose === 'speak' && r.account === null
  if (!supported) return { state: s, effect: 'unsupported' }
  const account = r.provider === 'native' ? null : r.provider === 'Realtime' || r.purpose === 'quota' ? 'B' : 'A'
  if (r.account !== account || !consent) return { state: s, effect: 'denied' }
  return { state: { ...s, bound: { ...r }, phase: 'active', truncate: manual }, effect: 'submit', destination: { ...r } }
}

function observe(route: Route, reading: Reading, observed: number): Observation {
  const whole = (n: number | null) => n !== null && Number.isSafeInteger(n) && n >= 0 ? n : null
  const compatible = reading.unit === 'characters'
  const quantity = compatible ? whole : (n: number | null) => n !== null && Number.isFinite(n) && n >= 0 ? n : null
  const used = quantity(reading.used)
  const limit = quantity(reading.limit)
  const known = compatible && used !== null && limit !== null
  return {
    route: { ...route }, observed, reading: { ...reading, used, limit, reset: whole(reading.reset) }, compatible, stale: false,
    remaining: known ? Math.max(0, limit - used) : null, percent: known && limit > 0 ? 100 * used / limit : null,
  }
}

export function step(s: State, e: Event): Result {
  if (e.kind === 'select') return { state: { ...s, selected: { ...e.route } }, effect: 'ignore' }
  if (e.kind === 'bind') return bind(s, e)
  if (e.kind === 'revoke' && s.phase === 'idle') {
    const revoked = s.revoked.some(old => sameRequest(old, e.route)) ? s.revoked : [...s.revoked, { ...e.route }]
    return { state: { ...s, revoked }, effect: 'ignore' }
  }
  const r = s.bound
  if (!r || !sameRequest(e.route, r)) return { state: s, effect: 'ignore' }
  if (s.phase !== 'active') return { state: s, effect: 'ignore' }
  if (e.kind === 'revoke') return { state: { ...s, phase: 'revoked' }, effect: 'ignore' }
  const uncertain = { ...s, phase: 'unknown' } as const
  const done = { ...s, phase: 'complete' } as const
  switch (e.kind) {
    case 'lost':
    case 'cancelledLocally': return { state: uncertain, effect: 'uncertain' }
    case 'quota_exceeded': return { state: done, effect: 'quota_exceeded' }
    case 'final_transcript':
    case 'final_transcript_with_timestamps':
    case 'committed_transcript':
      if (r.purpose !== 'transcribe') break
      if (!e.stableID) return { state: uncertain, effect: 'uncertain' }
      return { state: s, effect: e.kind === 'committed_transcript' ? 'commit' : 'preview', word: e.word }
    case 'audio':
      if (r.purpose !== 'speak' && r.purpose !== 'converse') break
      return e.success ? { state: s, effect: 'audio', destination: { ...r }, bytes: e.bytes } : { state: done, effect: 'error' }
    case 'speech_started':
      if (r.purpose !== 'converse') break
      return { state: uncertain, effect: 'interrupt', destination: { ...r }, ...(s.truncate ? { truncateMs: e.heard } : {}) }
    case 'quota':
      if (r.purpose === 'quota') return { state: done, effect: 'observation', observation: observe(r, e.reading, e.at) }
      break
    case 'timeout':
      if (r.purpose === 'quota') return {
        state: uncertain, effect: 'observation',
        observation: e.previous && samePort(e.previous.route, r) ? {
          ...e.previous, route: { ...e.previous.route }, reading: { ...e.previous.reading }, stale: true, remaining: null, percent: null,
        } : null,
      }
      return { state: uncertain, effect: 'uncertain' }
  }
  return { state: s, effect: 'ignore' }
}

const speech: Route = { provider: 'ElevenLabs', model: 'studio', account: 'A', id: 1, purpose: 'speak' }
const scribe: Route = { ...speech, purpose: 'transcribe' }
const quota: Route = { ...speech, account: 'B', purpose: 'quota' }
const chat: Route = { provider: 'Realtime', model: 'live', account: 'B', purpose: 'converse', id: 2 }
const native: Route = { provider: 'native', model: 'host', account: null, purpose: 'speak', id: 2 }
const request = (route: Route): Binding => ({ kind: 'bind', route, consent: true, manualTruncation: false })
const audio = (route: Route) => ({ kind: 'audio', route, success: true, bytes: 8 } as const)
function active(route: Route): State {
  const bound = step(initial(route), request(route))
  assert.equal(bound.effect, 'submit')
  return bound.state
}

function* routes(): Generator<Route> {
  for (const provider of ['ElevenLabs', 'Realtime', 'native'] as const) for (const account of ['A', 'B', null] as const)
    for (const model of ['studio', 'host', 'live', null] as const) for (const purpose of ['transcribe', 'speak', 'quota', 'converse'] as const)
      for (const id of [1, 2] as const) yield { provider, account, model, purpose, id }
}

test('V1-74-A · all 576 requested ports and consent states against the fixture grant list', () => {
  let count = 0
  for (const route of routes()) for (const consent of [true, false]) {
    const result = step(initial(route), { ...request(route), consent })
    const expected = [speech, scribe, quota, chat, native].find(grant =>
      JSON.stringify([grant.account, grant.model, grant.provider, grant.purpose]) ===
      JSON.stringify([route.account, route.model, route.provider, route.purpose]))
    assert.equal(result.effect === 'submit', !!expected && consent)
    assert.deepEqual(result.destination, expected && consent ? route : undefined)
    count++
  }
  assert.equal(count, 576)
  const attempt = (route: Route) => step(initial(route), request(route)).effect
  assert.equal(attempt({ ...speech, account: null }), 'unconfigured')
  assert.equal(attempt({ ...speech, purpose: 'quota' }), 'denied')
  assert.equal(attempt({ ...speech, model: null }), 'unsupported')
  for (const purpose of ['transcribe', 'quota', 'speak'] as const)
    assert.equal(attempt({ ...chat, purpose }), 'unsupported')
})

test('V1-74-B · finality and errors across the two provider protocols', () => {
  const s = active(scribe)
  const oak = { route: scribe, word: 'Oak', stableID: true } as const
  for (const kind of ['final_transcript', 'final_transcript_with_timestamps'] as const) {
    const candidate = step(s, { ...oak, kind })
    assert.deepEqual([candidate.effect, candidate.word], ['preview', 'Oak'])
    const elm = { ...oak, kind: 'committed_transcript', word: 'Elm' } as const
    assert.equal(step(candidate.state, elm).effect, 'commit')
    const failed = step(candidate.state, { route: scribe, kind: 'quota_exceeded' })
    assert.equal(failed.effect, 'quota_exceeded')
    assert.equal(step(failed.state, elm).effect, 'ignore')
    assert.equal(step(candidate.state, { ...elm, stableID: false }).effect, 'uncertain')
  }
  assert.equal(step(active(speech), { ...audio(speech), success: false }).effect, 'error')
  assert.equal(step(active(speech), { kind: 'cancelledLocally', route: speech }).state.phase, 'unknown')
  for (const manualTruncation of [false, true]) {
    const live = step(initial(chat), { ...request(chat), manualTruncation }).state
    const interrupted = step(live, { kind: 'speech_started', heard: 137, route: chat })
    assert.deepEqual([interrupted.destination, interrupted.truncateMs], [chat, manualTruncation ? 137 : undefined])
    assert.equal(step(interrupted.state, audio(chat)).effect, 'ignore')
  }
})

test('V1-74-C · balances, overage, incompatible units and stale observations cannot authorize another call', () => {
  const previous = active(quota)
  const measure = (used: number | null, limit: number | null, unit: Reading['unit'] = 'characters') =>
    step(previous, { kind: 'quota', route: quota, at: 10, reading: { used, limit, unit, reset: 100 } }).observation!
  const reading = measure(25000, 100000)
  assert.deepEqual([reading.remaining, reading.percent, reading.reading.reset], [75000, 25, 100])
  for (const [used, limit, remaining, percent] of [
    [0, 0, 0, null], [110, 100, 0, 110], [20, null, null, null], [null, 20, null, null],
  ] as const) {
    const o = measure(used, limit)
    assert.deepEqual([o.reading.used, o.reading.limit, o.remaining, o.percent], [used, limit, remaining, percent])
  }
  assert.equal(measure(-1, 10).remaining, null)
  assert.equal(measure(20, 100000, 'minutes').compatible, false)
  assert.equal(measure(20, 100000, 'minutes').remaining, null)
  const next = { ...quota, id: 2 } as const
  const timeout = { kind: 'timeout', route: next, previous: reading } as const
  const stale = step(active(next), timeout).observation!
  assert.deepEqual([stale.observed, stale.stale, stale.remaining], [10, true, null])
  const other = { ...reading, route: { ...quota, account: 'A' } } as const
  assert.equal(step(active(next), { ...timeout, previous: other }).observation, null)
})

test('V1-74-D · every audio origin under changed defaults, lost replies and revoked grants', () => {
  let count = 0
  for (const bound of [speech, chat]) for (const selected of [speech, { ...speech, account: 'B' } as const, chat, native])
    for (const condition of ['live', 'lost', 'revoke'] as const) {
      const changed = step(active(bound), { kind: 'select', route: selected }).state
      const s = condition === 'live' ? changed : step(changed, { kind: condition, route: bound }).state
      for (const source of routes()) {
        const origin = [source.account, source.model, source.provider, source.id, source.purpose].join('/')
        const out = step(s, audio(source))
        const valid = condition === 'live' && origin === (bound === speech ? 'A/studio/ElevenLabs/1/speak' : 'B/live/Realtime/2/converse')
        assert.equal(out.effect === 'audio', valid)
        assert.deepEqual(out.destination, valid ? bound : undefined)
        assert.equal(step(s, request(selected)).effect, 'ignore')
        count++
      }
    }
  assert.equal(count, 6912)
})

test('V1-74-D · a default-based retry would bill a second provider for the same interrupted operation', () => {
  const first = step(initial(speech), request(speech))
  const heard = step(first.state, audio(speech))
  assert.equal(heard.bytes, 8)
  const lost = step(heard.state, { kind: 'lost', route: speech })
  const changed = step(lost.state, { kind: 'select', route: chat }).state
  const revoked = step(changed, { kind: 'revoke', route: speech }).state
  const calls = [first, step(changed, request(chat)), step(revoked, request(speech))].filter(x => x.effect === 'submit')
  assert.deepEqual(calls.map(call => call.destination), [speech])
  assert.equal(revoked.phase, 'unknown', 'revocation gives no evidence about a lost submission')
  assert.equal(step(revoked, audio(speech)).effect, 'ignore')
  const weakRetry = step(initial(changed.selected), request(chat))
  assert.deepEqual(weakRetry.destination, chat)
  const fresh = active(chat)
  assert.equal(step(fresh, audio(speech)).effect, 'ignore')
  assert.deepEqual(step(fresh, audio(chat)).destination, chat)
  assert.equal(step(active(native), audio(native)).effect, 'audio')
})

function bindingOracle(apply: typeof step) {
  let cases = 0
  for (const selected of [speech, scribe, quota, chat, native]) {
    for (const signed of routes()) {
      const pending = initial(signed)
      const changed = apply(pending, { kind: 'select', route: selected }).state
      const signedTuple = [signed.account, signed.model, signed.provider, signed.id, signed.purpose]
      const actualTuple = [selected.account, selected.model, selected.provider, selected.id, selected.purpose]
      const eligible = signedTuple.every((value, i) => value === actualTuple[i])
      const result = apply(changed, request(signed))
      assert.equal(result.effect === 'submit', eligible, 'selection substituted for consent')
      assert.deepEqual(result.destination, eligible ? signed : undefined)
      cases++
    }
    const other = selected === chat ? native : chat
    // The revocation can arrive with the affected request selected, or while
    // a new default is selected. Switching back cannot resurrect old consent.
    for (const switched of [false, true]) {
      const s = initial(selected)
      const away = switched ? apply(s, { kind: 'select', route: other }).state : s
      const denied = apply(away, { kind: 'revoke', route: selected }).state
      const back = apply(denied, { kind: 'select', route: selected }).state
      const late = apply(back, request(selected))
      assert.equal(late.effect, 'denied', 'revocation was forgotten')
      assert.equal(late.destination, undefined)
      const fresh: Route = { ...selected, id: selected.id === 1 ? 2 : 1 }
      const renewed = apply(late.state, { kind: 'select', route: fresh }).state
      assert.equal(apply(renewed, { ...request(fresh), consent: false }).effect, 'denied')
      assert.equal(apply(renewed, request(fresh)).effect, 'submit', 'new grant was stranded')
    }
  }
  assert.equal(cases, 1440)
}

test('V1-74-A/D · a delayed consent names exactly one route, and revocation before binding survives reselection', () => {
  bindingOracle(step)
  const byDefault: typeof step = (s, e) => step(s, e.kind === 'bind' ? { ...e, route: s.selected } : e)
  const ignoreId: typeof step = (s, e) => step(s, e.kind === 'bind' ? { ...e, route: { ...e.route, id: s.selected.id } } : e)
  const ignoreRevocation: typeof step = (s, e) =>
    e.kind === 'revoke' && s.phase === 'idle' ? { state: s, effect: 'ignore' } : step(s, e)
  assert.throws(() => bindingOracle(byDefault), /selection substituted for consent/)
  assert.throws(() => bindingOracle(ignoreId), /selection substituted for consent/)
  assert.throws(() => bindingOracle(ignoreRevocation), /revocation was forgotten/)
})

function handoffOracle(translate: typeof step) {
  const sample = translate(active(speech), audio(speech))
  assert.ok(sample.destination)
  sample.destination.account = 'B'
  const wrong = translate(sample.state, audio({ ...speech, account: 'B' }))
  assert.equal(wrong.effect, 'ignore', 'downstream changed the authorized account')
  assert.equal(translate(sample.state, audio(speech)).effect, 'audio')
  const stop = translate(active(chat), { kind: 'speech_started', route: chat, heard: 137 })
  assert.ok(stop.destination)
  stop.destination.id = 1
  assert.deepEqual(stop.state.bound, chat, 'interruption changed the session lookup')
  const measured = translate(active(quota), { kind: 'quota', route: quota, at: 10,
    reading: { used: 1, limit: 10, unit: 'characters', reset: null } })
  assert.ok(measured.observation)
  measured.observation.route.account = 'A'
  assert.deepEqual(measured.state.bound, quota, 'reader changed the observed account')
}

test('V1-74-B/C/D · downstream consumers cannot rebind the saved session through returned metadata', () => {
  handoffOracle(step)
  const shareBinding: typeof step = (s, e) => {
    const out = step(s, e)
    return out.destination && s.bound ? { ...out, destination: s.bound } : out
  }
  const shareReading: typeof step = (s, e) => {
    const out = step(s, e)
    return out.observation && s.bound ? { ...out, observation: { ...out.observation, route: s.bound } } : out
  }
  assert.throws(() => handoffOracle(shareBinding), /downstream changed the authorized account/)
  assert.throws(() => handoffOracle(shareReading), /reader changed the observed account/)
})

function unitOracle(read: typeof step) {
  const values: readonly [number | null, number | null, number | null][] = [
    [null, null, null], [0, 0, 0], [2, 2, 2], [0.125, 0.125, null], [3.5, 3.5, null],
    [-0.25, null, null], [NaN, null, null], [Infinity, null, null], [-Infinity, null, null],
    [2 ** 53, 2 ** 53, null],
  ]
  for (const unit of ['minutes', 'characters'] as const) {
    const column = unit === 'minutes' ? 1 : 2
    for (const used of values) for (const limit of values) {
      const reading = { unit, used: used[0], limit: limit[0], reset: 1.5 }
      const result = read(active(quota), { kind: 'quota', route: quota, at: 10, reading })
      const observed = result.observation!
      assert.deepEqual(observed.reading, { unit, used: used[column], limit: limit[column], reset: null },
        'unit-specific precision was lost')
      if (unit === 'minutes') assert.deepEqual([observed.compatible, observed.remaining, observed.percent],
        [false, null, null], 'duration implied character allowance')
    }
  }
}

test('V1-74-C · 200 usage and limit pairs retain finite fractional minutes and exact whole characters', () => {
  unitOracle(step)
  const integerOnly: typeof step = (s, e) => {
    if (e.kind !== 'quota' || e.reading.unit !== 'minutes') return step(s, e)
    const used = Number.isSafeInteger(e.reading.used) ? e.reading.used : null
    return step(s, { ...e, reading: { ...e.reading, used } })
  }
  const fractionalCounts: typeof step = (s, e) => {
    const out = step(s, e)
    if (e.kind === 'quota' && out.observation && e.reading.unit === 'characters' &&
        e.reading.used !== null && Number.isFinite(e.reading.used) && e.reading.used >= 0)
      out.observation.reading.used = e.reading.used
    return out
  }
  for (const weaker of [integerOnly, fractionalCounts]) assert.throws(() => unitOracle(weaker), /unit-specific precision/)
})
