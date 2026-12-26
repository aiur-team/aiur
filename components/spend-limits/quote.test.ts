import assert from 'node:assert/strict'
import test from 'node:test'
import { quoteReservation, type QuotePolicy, type QuoteRequest, type SpendPorts } from './quote.ts'

const account = { name: 'account', unit: 'turns', left: '8' }
const initiative = { name: 'initiative', unit: 'turns', left: '3' }
const policy: QuotePolicy = { windows: [account, initiative], enforcement: 'verified', overage: 'blocked' }
const request: QuoteRequest = { amount: '3', unit: 'turns', includedOnly: true }

test('An unticketed preview must fit both account and initiative without making a hold', () => {
  const before = structuredClone(policy)
  assert.deepEqual(quoteReservation(request, policy), { fits: true, because: [] })
  assert.deepEqual(quoteReservation({ ...request, amount: '4' }, policy), {
    fits: false, because: [{ window: 'initiative', reason: 'exhausted' }],
  })
  assert.deepEqual(policy, before)
})

test('Adjacent amounts above the safe integer range are different quotes', () => {
  const windows = [{ ...account, left: '9007199254740992' }, { ...initiative, left: '9007199254740994' }]
  const quote = (amount: string) => quoteReservation({ ...request, amount }, { ...policy, windows })
  assert.equal(quote('9007199254740992').fits, true)
  assert.deepEqual(quote('9007199254740993'), { fits: false, because: [{ window: 'account', reason: 'exhausted' }] })
})

test('Cash cannot supplement a short subscription window, even when the total is large', () => {
  const cash = { name: 'cash', unit: 'usd-cents', left: '5000' }
  const windows = [account, { ...initiative, left: '2' }, cash]
  assert.deepEqual(quoteReservation(request, { ...policy, windows }), { fits: false, because: [
    { window: 'initiative', reason: 'exhausted' }, { window: 'cash', reason: 'wrong-unit' },
  ] })
})

test('An included-only quote needs evidence that the route stops before spending paid credits', () => {
  for (const overage of ['possible', 'unknown', undefined] as const) {
    assert.deepEqual(quoteReservation(request, { ...policy, overage }), { fits: false, because: [{ reason: 'overage' }] })
  }
})

test('An unknown or unsupported ceiling cannot serve a strict budget', () => {
  for (const enforcement of ['unavailable', 'unknown'] as const) {
    assert.deepEqual(quoteReservation(request, { ...policy, enforcement }),
      { fits: false, because: [{ reason: 'unenforceable' }] })
  }
})

test('A caller cannot hide tighter windows. Every missing or insufficient reading remains visible.', () => {
  const windows = [account, { ...initiative, left: '2' }, { ...account, name: 'weekly', left: '0' },
    { name: 'monthly', unit: 'turns' }, { name: 'project', unit: 'turns', left: null }]
  const narrowed = { ...request, windows: ['account'] }
  assert.deepEqual(quoteReservation(narrowed, { ...policy, windows }), { fits: false, because: [
    { window: 'initiative', reason: 'exhausted' }, { window: 'weekly', reason: 'exhausted' },
    { window: 'monthly', reason: 'unknown' }, { window: 'project', reason: 'unknown' },
  ] })
  assert.deepEqual(quoteReservation(request, { ...policy, windows: windows.slice(0, 3).toReversed() }).because,
    [{ window: 'weekly', reason: 'exhausted' }, { window: 'initiative', reason: 'exhausted' }])
})

test('Money has its own integer unit. Neither another currency nor turns can fill a gap.', () => {
  const usd = { unit: 'usd-cents', amount: '10', includedOnly: false }
  const window = { name: 'monthly', unit: 'usd-cents', left: '10' }
  const quote = (unit: string, left: string) => quoteReservation(usd,
    { enforcement: 'verified', windows: [{ ...window, unit, left }] })
  assert.equal(quote('usd-cents', '10').fits, true)
  assert.equal(quote('usd-cents', '9').fits, false)
  for (const unit of ['eur-cents', 'turns']) {
    assert.deepEqual(quote(unit, '1000').because, [{ window: 'monthly', reason: 'wrong-unit' }])
  }
})

test('A soft target needs explicit opt-in on both sides and cannot relax a strict cap', () => {
  const advisory = { ...request, advisory: true }
  const target = { ...policy, enforcement: 'advisory' } as const
  assert.equal(quoteReservation(request, target).fits, false)
  assert.equal(quoteReservation(advisory, target).fits, true)
  assert.equal(quoteReservation({ ...advisory, amount: '4' }, target).fits, false)
  assert.equal(quoteReservation(advisory, { ...target, overage: 'unknown' }).fits, false)
  assert.equal(quoteReservation(advisory, { ...policy, enforcement: 'unknown' }).fits, false)
})

test('Reject noncanonical amounts and never interpret a malformed balance as available', () => {
  const invalid = ['', '01', '00', '+1', '-1', '0x10', '1e3', '1.00', ' 2', '2 ', '3\n', '３', 4, NaN, 4n, null, undefined]
  for (const amount of ['0', ...invalid]) {
    const quote = quoteReservation({ ...request, amount } as QuoteRequest, policy)
    assert.deepEqual(quote, { fits: false, because: [{ reason: 'invalid' }] })
  }
  for (const left of invalid) {
    const windows = [{ ...account, left }] as QuotePolicy['windows']
    assert.deepEqual(quoteReservation(request, { ...policy, windows }).because, [{ window: 'account', reason: 'unknown' }])
  }
})

test('Missing identities, duplicate windows and ambiguous controls cannot yield a fitting quote', () => {
  for (const windows of [[], [account, account], [{ ...account, name: ' ' }], [{ ...account, unit: '' }],
    [null], [account, undefined]]) {
    assert.equal(quoteReservation(request, { ...policy, windows } as QuotePolicy).fits, false)
  }
  for (const patch of [{ unit: '' }, { unit: '\ud800' }, { includedOnly: undefined }, { includedOnly: 'false' },
    { advisory: 'yes' }]) {
    assert.equal(quoteReservation({ ...request, ...patch } as QuoteRequest, policy).fits, false)
  }
  assert.equal(quoteReservation(request, null as unknown as QuotePolicy).fits, false)
  const incomplete = { windows: [account], overage: 'blocked' } as unknown as QuotePolicy
  assert.equal(quoteReservation(request, incomplete).fits, false)
  const malformed = { ...policy, overage: 'maybe' } as unknown as QuotePolicy
  assert.equal(quoteReservation({ ...request, includedOnly: false }, malformed).fits, false)
})

test('Two workers preview the last unit without invoking the simulated writer', () => {
  const last = Object.freeze({ ...account, left: '1' })
  const owner: QuotePolicy & SpendPorts = Object.freeze({
    ...policy, windows: Object.freeze([last, initiative]),
    reserve() { assert.fail('a preview created a hold') },
    settle() { assert.fail('a preview changed usage') },
  })
  for (const run of ['one', 'two']) {
    const candidate = { ...request, run, amount: '1' }
    assert.deepEqual(quoteReservation(candidate, owner), { fits: true, because: [] })
  }
  assert.equal(last.left, '1')
})

// A small independent oracle spends whole turns from each purse. The production path uses decimal text.
function compare(read: typeof quoteReservation) {
  let checked = 0, fit = 0
  const readings = [null, 0, 1, 2, 3, 4].flatMap(balance =>
    ['turns', 'usd-cents'].map(unit => ({ unit, balance })))
  const window = (name: string, { unit, balance }: typeof readings[number]) =>
    ({ name, unit, left: balance === null ? null : String(balance) })
  for (const a of readings) for (const b of readings) for (const amount of [1, 2, 3, 4]) {
    const windows = [window('account', a), window('initiative', b)]
    const available = Math.min(a.balance ?? 0, b.balance ?? 0)
    const covered = a.unit === 'turns' && b.unit === 'turns' && available - amount >= 0
    for (const includedOnly of [true, false]) for (const overage of ['possible', 'blocked', undefined] as const) {
      const proposal = { unit: 'turns', amount: String(amount), includedOnly }
      const result = read(proposal, { windows, enforcement: 'verified', overage })
      assert.equal(result.fits, covered && (!includedOnly || overage === 'blocked'),
        JSON.stringify({ proposal, windows, overage }))
      checked++
      if (result.fits) fit++
    }
  }
  return { checked, fit }
}

test('All pairs of 12 account and initiative readings, four requests and six subscription choices', () => {
  assert.deepEqual(compare(quoteReservation), { checked: 3456, fit: 120 })
})

test('Negative controls catch omitted windows, cash substitution, missing readings and assumed protection', () => {
  const wrong: (typeof quoteReservation)[] = [
    (ask, p) => quoteReservation(ask, { ...p, windows: p.windows.slice(0, 1) }),
    (ask, p) => quoteReservation(ask, { ...p, windows: p.windows.map(w => ({ ...w, unit: ask.unit })) }),
    (ask, p) => quoteReservation(ask, { ...p, windows: p.windows.map(w => ({ ...w, left: w.left ?? '4' })) }),
    (ask, p) => quoteReservation(ask, { ...p, overage: 'blocked' }),
  ]
  for (const read of wrong) assert.throws(() => compare(read), assert.AssertionError)
})
