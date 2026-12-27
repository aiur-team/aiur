/** A decimal amount as text, so no digit is lost. */
export type Money = { currency: string, amount: string }
/** What was measured and charged. null means that the provider did not say. */
export type Usage = {
  // input includes cached and cacheWrite. A host whose provider reports them
  // apart must add them first.
  tokens: { input: number | null, cached: number | null, cacheWrite: number | null, output: number | null }
  // The charges the provider reported, each in its own currency. An empty list
  // is unknown like null, so send an amount of 0 for a confirmed free use.
  charges: readonly Money[] | null
  // Units of a plan, such as requests or credits. They are not money.
  subscription: readonly { unit: string, amount: string }[] | null
}
type Category = keyof Usage['tokens']
/** One named rate table that fits the model, date and context size of the usage. */
export type Rates = { revision: string, currency: string, perMillion: Partial<Record<Category, string>> }

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const decimal = (value: unknown): value is string => typeof value === 'string' && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)
const currencyCode = (value: unknown) => typeof value === 'string' && /^[A-Z]{3}$/.test(value)

type Exact = { digits: bigint, places: number }
const exact = (value: string): Exact => ({ digits: BigInt(value.replace('.', '')), places: value.split('.')[1]?.length ?? 0 })
function add(a: Exact, b: Exact): Exact {
  const places = Math.max(a.places, b.places), scaled = (value: Exact) => value.digits * 10n ** BigInt(places - value.places)
  return { digits: scaled(a) + scaled(b), places }
}
function show({ digits, places }: Exact) {
  const all = String(digits).padStart(places + 1, '0'), point = all.length - places
  const fraction = all.slice(point).replace(/0+$/, '')
  return all.slice(0, point) + (fraction && '.' + fraction)
}

/** One exact sum for each name, or null without rows. Different names are never added or converted. */
export function sums(rows: readonly { name: string, amount: string }[] | null) {
  if (!rows?.length) return null
  const totals = new Map<string, Exact>()
  for (const { name, amount } of rows) totals.set(name, add(totals.get(name) ?? { digits: 0n, places: 0 }, exact(amount)))
  return Object.fromEntries([...totals].map(([name, total]) => [name, show(total)]))
}

/**
 * Show reported charges, subscription units and an API-equivalent estimate next to each other. Repricing changes only the estimate.
 * @returns `invalid` for an impossible count or amount. An incomplete estimate names each category without a count or a rate and is a lower bound.
 */
export function priceUsage(usage: Usage, rates: Rates) {
  // One copy, so the values that were checked are the values in the result.
  const { tokens: { input, cached, cacheWrite, output }, charges, subscription } = structuredClone(usage)
  const { revision, currency, perMillion } = structuredClone(rates), counts = [input, cached, cacheWrite, output]
  if (counts.some(count => count != null && !(Number.isSafeInteger(count) && count >= 0)) ||
    (input != null && (cached ?? 0) + (cacheWrite ?? 0) > input)) return 'invalid'
  if (!text(revision) || !currencyCode(currency) || !Object.values(perMillion).every(rate => rate === undefined || decimal(rate)) ||
    charges?.some(row => !currencyCode(row.currency) || !decimal(row.amount)) || subscription?.some(row => !text(row.unit) || !decimal(row.amount))) return 'invalid'

  // Cached and written tokens have their own rates, so take them out of the input.
  const parts: [Category, number | null][] = [
    ['input', input == null || cached == null || cacheWrite == null ? null : input - cached - cacheWrite],
    ['cached', cached], ['cacheWrite', cacheWrite], ['output', output]]
  let sum: Exact = { digits: 0n, places: 0 }
  const missing: Category[] = []
  for (const [name, count] of parts) {
    const rate = perMillion[name]
    if (count == null || (count > 0 && rate === undefined)) { missing.push(name); continue }
    if (rate === undefined) continue
    const { digits, places } = exact(rate)
    // A rate is for a million tokens.
    sum = add(sum, { digits: digits * BigInt(count), places: places + 6 })
  }
  return {
    tokens: { input, cached, cacheWrite, output },
    reported: sums(charges?.map(row => ({ name: row.currency, amount: row.amount })) ?? null),
    subscription: sums(subscription?.map(row => ({ name: row.unit, amount: row.amount })) ?? null),
    estimate: { basis: 'api-equivalent' as const, rateRevision: revision, currency, amount: show(sum), complete: !missing.length, missing },
  }
}
