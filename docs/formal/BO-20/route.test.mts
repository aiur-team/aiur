import assert from 'node:assert/strict'
import test from 'node:test'
import { chooseRoute, type Kind, type Looser, type Offer, type Request } from './route.mts'

const ask = (operations: string[], inputs: string[] = ['text'], result: NonNullable<Request['prior']>['result'] = 'none'): Request =>
  ({ id: 'M1', account: 'P', session: 'S1', target: 'A/R1', major: 1, operations, inputs, nowMs: 100, prior: { id: 'M1', result } })
const listed = (change: Partial<Offer> = {}): Offer => ({ kind: 'native', account: 'P', session: 'S1', target: 'A/R1', major: 1, operations: ['send'], inputs: ['text'], muted: false, permitted: true,
  observedMs: 90, endsMs: 200, ...change })
const missing = (request: Request, ...offers: Offer[]) => { const route = chooseRoute(request, offers); return route.do === 'unavailable' ? route.missing.map(item => item.missing) : route.do }

test('BO-20 allowed: a session that can only send carries a normal message, and a bridge helps only when it is needed', () => {
  assert.deepEqual(chooseRoute(ask(['send']), [listed()]), { do: 'send by', kind: 'native', session: 'S1' })
  const khala = listed({ kind: 'bridge', session: 'K1', operations: ['send', 'wake'] })
  assert.deepEqual(chooseRoute(ask(['send']), [khala, listed()]), { do: 'send by', kind: 'native', session: 'S1' })
  assert.deepEqual(chooseRoute(ask(['send', 'wake'], ['text'], 'unsupported'), [listed(), khala]), { do: 'send by', kind: 'bridge', session: 'K1' })
})

test('BO-20 refused: missing operations, parts of two sessions, another channel, an upgrade, a muted peer and the end of a listing', () => {
  assert.deepEqual(missing(ask(['launch', 'cancel', 'result']), listed({ operations: ['send', 'launch'] })), [['cancel', 'result']])
  assert.deepEqual(missing(ask(['send', 'wake'], ['image']), listed({ target: 'B/R1', operations: ['send', 'wake'] })), [['recipient', 'image']])
  assert.deepEqual(missing(ask(['gpu', 'write']), listed({ operations: ['gpu'] }), listed({ kind: 'bridge', session: 'S2', operations: ['write'] })), [['write'], ['gpu']])
  assert.deepEqual(missing(ask(['send']), listed({ major: 2 })), [['major']])
  assert.deepEqual(chooseRoute({ ...ask(['read'], []), major: 1 }, [listed({ operations: ['read'] })]), { do: 'send by', kind: 'native', session: 'S1' })
  assert.deepEqual(missing(ask(['send', 'wake']), listed({ operations: ['send', 'wake'], muted: true })), [['wake']])
  assert.deepEqual([missing(ask(['send']), listed({ endsMs: 100 })), missing(ask(['send']), listed({ endsMs: null })), missing(ask(['send']))], [[['current listing']], [['current listing']], []])
  for (const change of [{ id: '' }, { target: '' }, { operations: [] }, { prior: { id: 'M2', result: 'none' as const } }])
    assert.equal(chooseRoute({ ...ask(['send']), ...change }, [listed()]).do, 'invalid')
  assert.equal(chooseRoute(ask(['send']), [listed({ observedMs: 100 })]).do, 'send by')
  assert.equal(chooseRoute({ ...ask(['send']), nowMs: NaN }, [listed()]).do, 'invalid')
  assert.equal(chooseRoute({ ...ask(['send']), prior: undefined }, [listed()]).do, 'check receipt')
  // Two listings of one session: both are explained, and the newer one counts, in both orders.
  const twoOf = [listed({ permitted: false }), listed({ major: 2 })]
  const older = listed({ operations: ['send', 'wake'], observedMs: 80 }), newer = listed(), wake = ask(['send', 'wake'])
  for (const flip of [false, true]) {
    const order = (list: Offer[]) => flip ? [...list].reverse() : list
    assert.deepEqual(missing(ask(['send']), ...order(twoOf)), [['major'], ['permission']])
    assert.deepEqual(missing(wake, ...order([older, newer])), [['newest listing'], ['wake']])
    assert.equal(chooseRoute(ask(['send']), order([older, newer])).do, 'send by')
    // Two listings of one moment disagree, so neither proves the wake.
    assert.deepEqual(missing(wake, ...order([listed({ operations: ['send', 'wake'] }), newer])), [['wake'], ['newest listing']])
    // Another session, recipient, account or kind says nothing about this one.
    for (const other of [{ session: 'S2' }, { target: 'B/R1' }, { account: 'Q' }, { kind: 'bridge' as const }])
      assert.equal(chooseRoute(wake, order([older, listed(other)])).do, 'send by')
  }
  const loose = chooseRoute(ask(['send']), twoOf, 'one reason for each session')
  assert.equal(loose.do === 'unavailable' && loose.missing.length, 1)
  for (const session of ['', undefined as unknown as string])
    assert.deepEqual(missing(ask(['send']), listed({ kind: 'bridge', session })), [['session']])
  // An offer without one of its fields never carries a message. Only a missing mute state does no harm to a plain send.
  for (const field of ['account', 'session', 'target', 'major', 'permitted', 'observedMs', 'endsMs', 'muted'] as const) {
    const { [field]: _, ...rest } = listed({ operations: ['send', 'wake'] })
    assert.equal(chooseRoute(ask(['send', 'wake']), [rest as Offer]).do, 'unavailable', field)
  }
})

// Every offer with at most one defect, together with what is really true about it.
const abilities = [0, 1, 2, 3, 4, 5, 6, 7].map(mask => ['send', 'wake', 'image'].filter((_, i) => mask & 1 << i))
const defects: Partial<Offer>[] = [{}, { account: 'Q' }, { session: 'S9' }, { target: 'B/R1' }, { major: 2 }, { endsMs: 100 }, { endsMs: null }, { permitted: false }, { muted: true }, { observedMs: 101 }, { session: '' }]
type State = NonNullable<Request['prior']>['result']
// "odd" is a result that this version does not know.
function choices(looser?: Looser, stopAt = '') {
  const offers = (kind: Kind) => [undefined, ...defects.flatMap(defect => abilities.map(can => ({ can, defect, offer: listed({ kind, session: kind === 'native' ? 'S1' : 'K1',
    operations: can.filter(name => name !== 'image'), inputs: ['text', ...can.filter(name => name === 'image')], ...defect }) })))]
  const requests = [ask(['send']), ask(['send', 'wake']), ask(['send'], ['text', 'image'])], needs = [['send'], ['send', 'wake'], ['send', 'image']]
  const counts: Record<string, number> = {}, faults = new Set<string>()
  // The own session may have a newer listing that withdrew every operation.
  const empty = listed({ operations: [], observedMs: 95 })
  for (const newer of [undefined, empty]) for (const own of offers('native')) for (const other of offers('bridge')) for (const [i, request] of requests.entries())
    for (const result of ['none', 'unsupported', 'refused', 'accepted', 'unknown', 'odd', undefined] as const) {
      const rows = [own, other].filter(row => row !== undefined), given = [...rows.map(({ offer }) => offer), ...(newer ? [newer] : [])]
      const full = { ...request, prior: result && { id: 'M1', result: result as State } }
      const route = chooseRoute(full, given, looser), name = route.do === 'send by' ? route.kind : route.do
      counts[name] = (counts[name] ?? 0) + 1
      // Judged on how each offer was built. A bridge has its own session, and a muted peer matters only for a wake.
      const fits = (row: typeof own) => row && needs[i].every(need => row.can.includes(need)) &&
        !(newer && row === own) && (row.defect === defects[0] || (row.defect === defects[2] && row === other) || (row.defect === defects[8] && i !== 1))
      if (route.do === 'send by') {
        if (result === undefined || !['none', 'unsupported'].includes(result)) faults.add('second send')
        if (!fits(route.kind === 'native' ? own : other)) faults.add('unproven route')
        if (route.kind === 'bridge' && fits(own)) faults.add('bridge without need')
      }
      if (route.do === 'unavailable' && (fits(own) || fits(other))) faults.add('missed route')
      if (route.do === 'unavailable' && route.missing.some(item => !item.missing.length)) faults.add('no reason given')
      if (route.do === 'unavailable' && route.missing.length !== given.length) faults.add('reason lost')
      if (faults.has(stopAt)) return { counts, faults: [stopAt] }
      if (given.length > 1 && !looser) assert.deepEqual(chooseRoute(full, [...given].reverse()), route)
    }
  return { counts, faults: [...faults] }
}

test('BO-20 bounded: every request with every pair of offers', () => {
  const { counts, faults } = choices()
  assert.deepEqual(faults, [])
  assert.deepEqual(counts, { unavailable: 84_984, stop: 47_526, 'check receipt': 190_104, bridge: 7_576, native: 2_492 })
})

test('BO-20 negative control: each weaker choice breaks the promise it was meant to keep', () => {
  const looser: Record<Looser, string> = {
    'add offers together': 'unproven route', 'ignore the account': 'unproven route', 'ignore the session': 'unproven route', 'ignore the recipient': 'unproven route', 'ignore the major': 'unproven route',
    'ignore the end': 'unproven route', 'no end means valid': 'unproven route', 'ignore permission': 'unproven route', 'ignore operations': 'unproven route', 'ignore inputs': 'unproven route',
    'a muted peer wakes': 'unproven route', 'unknown may try the bridge': 'second send', 'refused may try the bridge': 'second send', 'missing history means new': 'second send',
    'prefer the bridge': 'bridge without need', 'believe a listing from the future': 'unproven route', 'an unknown result means new': 'second send', 'an older listing still counts': 'unproven route',
    'one reason for each session': 'reason lost', 'a bridge needs no session name': 'unproven route',
  }
  for (const [rule, fault] of Object.entries(looser)) assert.ok(choices(rule as Looser, fault).faults.includes(fault), rule)
})
