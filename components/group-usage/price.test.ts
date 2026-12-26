import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { applyMeasurement, usage as ledger } from './events.ts'
import { priceUsage, type Rates, type Usage } from './price.ts'

const used = (more: Partial<Usage['tokens']> = {}): Usage =>
  ({ tokens: { input: 100, cached: 40, cacheWrite: 0, output: 0, ...more }, charges: [{ currency: 'EUR', amount: '0.30' }], subscription: null })
const table = (perMillion: Rates['perMillion'] = { input: '2', cached: '1' }, more: Partial<Rates> = {}): Rates =>
  ({ revision: 'rates-1', currency: 'USD', perMillion, ...more })
function price(usage: Usage, rates = table()) {
  const result = priceUsage(usage, rates)
  assert.ok(result !== 'invalid', JSON.stringify([usage, rates]))
  return result
}

test('100 input tokens with 40 cached at 2 and 1 for each million cost 0.00016', () => {
  assert.deepEqual(price(used()), {
    tokens: { input: 100, cached: 40, cacheWrite: 0, output: 0 }, reported: { EUR: '0.3' }, subscription: null,
    estimate: { basis: 'api-equivalent', rateRevision: 'rates-1', currency: 'USD', amount: '0.00016', complete: true, missing: [] },
  })
})

test('a new price changes only the estimate, and the charge keeps its amount and currency', () => {
  const usage = used({ cached: 0 }), saved = structuredClone(usage)
  const [three, four] = ['3', '4'].map(input => price(usage, table({ input }, { revision: 'rates-' + input })))
  assert.deepEqual([three.estimate.amount, four.estimate.amount], ['0.0003', '0.0004'])
  for (const { tokens, reported } of [three, four]) assert.deepEqual([tokens, reported], [saved.tokens, { EUR: '0.3' }])
  assert.deepEqual(usage, saved)
  // The result is a copy. Changing it does not change the record.
  three.tokens.input = 0
  assert.deepEqual(usage, saved)
})

test('a missing rate or count is named and never free, and the rate can come later', () => {
  const partly = price(used(), table({ input: '2' })).estimate
  assert.deepEqual([partly.amount, partly.complete, partly.missing], ['0.00012', false, ['cached']])
  assert.deepEqual([price(used()).estimate.amount, price(used()).reported], ['0.00016', { EUR: '0.3' }])
  const missing = (tokens: Partial<Usage['tokens']>, rates = table({ input: '2', cached: '1', cacheWrite: '3', output: '8' })) => price(used(tokens), rates).estimate.missing
  // If one part of the input is unknown, the rest of the input is unknown too.
  assert.deepEqual(missing({ cached: null }), ['input', 'cached'])
  assert.deepEqual(missing({ cacheWrite: null }), ['input', 'cacheWrite'])
  assert.deepEqual(missing({ input: null }), ['input'])
  assert.deepEqual(missing({ output: null }), ['output'])
  assert.deepEqual(missing({ cacheWrite: undefined }), ['input', 'cacheWrite'])
  // No tokens need no rate. A rate of zero is a known rate.
  assert.deepEqual(missing({}, table({ input: '2', cached: '0' })), [])
  assert.equal(price(used(), table({ input: '2', cached: '0' })).estimate.amount, '0.00012')
})

test('charges and subscription units are added by name, and nothing is converted', () => {
  const usage: Usage = { ...used(), charges: [{ currency: 'USD', amount: '0.1' }, { currency: 'EUR', amount: '0.30' }, { currency: 'USD', amount: '0.2' }],
    subscription: [{ unit: 'requests', amount: '1' }, { unit: 'requests', amount: '2' }] }
  const { reported, subscription, estimate } = price(usage)
  assert.deepEqual([reported, subscription, estimate.amount], [{ USD: '0.3', EUR: '0.3' }, { requests: '3' }, '0.00016'])
  // An unknown charge stays unknown. A reported zero is a number.
  assert.equal(price({ ...usage, charges: null }).reported, null)
  assert.equal(price({ ...usage, charges: [] }).reported, null)
  assert.deepEqual(price({ ...usage, charges: [{ currency: 'USD', amount: '0.00' }] }).reported, { USD: '0' })
  // A unit can have any name.
  const odd = price({ ...usage, subscription: [{ unit: '__proto__', amount: '5' }] }).subscription!
  assert.deepEqual(Object.entries(odd), [['__proto__', '5']])
})

test('amounts stay exact beyond the precision of a number', () => {
  const most = Number.MAX_SAFE_INTEGER
  assert.equal(price(used({ input: most, cached: 0 }), table({ input: '0.075' })).estimate.amount, '675539944.105574325')
  assert.equal(price({ ...used(), charges: [{ currency: 'USD', amount: '9007199254740993' }, { currency: 'USD', amount: '0.000000000000000001' }] }).reported!.USD,
    '9007199254740993.000000000000000001')
  assert.equal(price(used({ input: 5_000_000, cached: 0 }), table({ input: '20' })).estimate.amount, '100')
})

test('an impossible count, rate or amount gives no price', () => {
  for (const tokens of [{ input: -1 }, { input: 1.5 }, { output: NaN }, { cached: 101 }, { cached: 60, cacheWrite: 41 }, { input: 2 ** 53 }])
    assert.equal(priceUsage(used(tokens), table()), 'invalid', JSON.stringify(tokens))
  // The parts alone can already be too many.
  for (const amount of ['-1', '1e3', '', '.5', '1.', ' 1', '01', '1,5', 'NaN', 5 as unknown as string]) {
    assert.equal(priceUsage(used(), table({ input: amount, cached: '1' })), 'invalid', String(amount))
    assert.equal(priceUsage({ ...used(), charges: [{ currency: 'USD', amount }] }, table()), 'invalid', String(amount))
    assert.equal(priceUsage({ ...used(), subscription: [{ unit: 'requests', amount }] }, table()), 'invalid', String(amount))
  }
  for (const more of [{ revision: '' }, { currency: 'usd' }, { currency: 'US' }]) assert.equal(priceUsage(used(), table(undefined, more)), 'invalid')
  assert.equal(priceUsage({ ...used(), charges: [{ currency: '', amount: '1' }] }, table()), 'invalid')
  assert.equal(priceUsage({ ...used(), subscription: [{ unit: ' ', amount: '1' }] }, table()), 'invalid')
})

test('an attempt read from the ledger is priced, and a gap in the ledger stays a gap in the price', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const scope = { project: 'garden', provider: 'p1', run: 'r1', attempt: 'a1', account: 'P' }
  const save = (unit: string, amount: number | null, version = 1) => {
    const receipt = applyMeasurement({ ...scope, unit, stream: 's1', kind: 'event', epoch: 1, event: 1, version, amount }, db)
    assert.ok(typeof receipt === 'object')
    return receipt.snapshot
  }
  // An answer without an exact amount becomes null, never zero.
  const count = (unit: string, snapshot: string) => {
    const result = ledger.attempt({ ...scope, unit, snapshot }, { db, permits: () => true })
    return typeof result === 'object' && result.complete ? Number(result.actual) : null
  }
  const estimate = (snapshot: string) => price(used({ input: count('input', snapshot), cached: count('cached', snapshot), output: count('output', snapshot) }),
    table({ input: '2', cached: '1', output: '8' })).estimate
  save('input', 100)
  save('cached', null)
  const first = save('output', 10), second = save('cached', 40, 2)
  assert.deepEqual([estimate(first).amount, estimate(first).missing], ['0.00008', ['input', 'cached']])
  assert.deepEqual([estimate(second).amount, estimate(second).missing], ['0.00024', []])
})

/** Another way to the same price: pay for each token on its own, in millionths of a millionth. */
function tokenByToken({ tokens: { input, cached, cacheWrite, output } }: Usage, { perMillion }: Rates) {
  const missing = new Set<string>()
  let sum = 0
  const pay = (name: 'input' | 'cached' | 'cacheWrite' | 'output') => { if (perMillion[name] === undefined) missing.add(name); else sum += Number(perMillion[name]) }
  for (let token = 0; token < input!; token++) pay(token < cached! ? 'cached' : token < cached! + cacheWrite! ? 'cacheWrite' : 'input')
  for (let token = 0; token < output!; token++) pay('output')
  return { sum, missing: [...missing].sort() }
}

test('bounded: every small count and rate table agrees with a price for each token', () => {
  const counts = [0, 1, 2, 3], prices = [undefined, '0', '3']
  let checked = 0
  for (const input of counts) for (const cached of counts) for (const cacheWrite of counts) for (const output of [0, 2]) {
    for (const a of prices) for (const b of prices) for (const c of prices) for (const d of prices) {
      const usage = used({ input, cached, cacheWrite, output }), rates = table({ input: a, cached: b, cacheWrite: c, output: d }), result = priceUsage(usage, rates)
      checked++
      if (cached + cacheWrite > input) { assert.equal(result, 'invalid'); continue }
      assert.ok(result !== 'invalid')
      const expected = tokenByToken(usage, rates)
      assert.deepEqual([Number(result.estimate.amount).toFixed(6), result.estimate.missing.toSorted(), result.estimate.complete],
        [(expected.sum / 1e6).toFixed(6), expected.missing, !expected.missing.length])
    }
  }
  assert.equal(checked, 4 ** 3 * 2 * 3 ** 4)
})
