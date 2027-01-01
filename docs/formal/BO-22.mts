import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-22.md, integration/reviews/14-26.md, integration/methods.json (V1-22-B),
// integration/LOOPS.md, components/group-usage/{ticket,events,price}.ts and #9930.
// Domain of the ledger: every list of up to four deliveries from 15. They hold two sessions with the same event number, a correction, a second host,
// a contradiction, another account, an unnamed session, a missing account, one session reported as events and as a counter, a counter with a correction, a drop and a new epoch, and one save that fails.
// Domain of a ticket read: 144 combinations of access, snapshot, index, record, partial removal and gaps. Of an attempt read: 7 identity fields, each right or changed,
// access and 5 kinds of evidence. Of a price: 5 token counts per category, unknown included, and each rate known or missing.
// Of the costs: 4 invoices and every order of up to four reads with two rate tables.
// Assignment: one authorized attempt, two ticket generations, a missing or observed release, an attempted change and two delivery failures.
export const contract = {
  owner: 'BO-22',
  scope: 'Measured tokens from many hosts in one ledger, what one ticket or attempt used, and an estimated price beside the charge that a provider reported.',
  assumptions: [
    'A provider names its account, stream, event and version, and says when a counter starts again. Only an authenticated host can add a row.',
    'One store adds a row and gives its position in one step. A row never changes later.',
    'A higher version of one event corrects all lower ones. A counter reading includes everything before it in the same epoch.',
    'Runner supplies authenticated attempt evidence. The first binding is durable before dispatch. Each retry uses the same Ledger.',
    'Rates come from a named rate table. Their unit is one millionth of a millionth of the currency for each token.',
  ],
  invariants: [
    'One event of one stream counts once, however often and from however many hosts it arrives, and in every order.',
    'Equal event numbers of two sessions, accounts or providers stay separate.',
    'A use that arrives both as events and as a counter of one stream is never added twice. The larger of the two counts, and the total is not complete.',
    'A total is called complete only if each account and stream is known, each stream has one kind, no version contradicts itself, no counter dropped without a new epoch and no epoch is missing.',
    'A row that was not saved gets no receipt. A repeated row gets its first position.',
    'One Runner handoff keeps its original ticket incarnation and observed model or explicit gap, even after a lost reply and a reopen.',
    'A snapshot keeps its total after later rows.',
    'A permission counts only for the repository or project it names.',
    'No access, no record, removed history and an outage are four different answers. None of them is zero.',
    'The total that is left in a partly removed history is only a lower bound. It is shown, and it is never called complete.',
    'An attempt is found only by its full identity: project, provider, run, attempt, account, unit and snapshot. Evidence that may belong to it but lacks a part makes it incomplete.',
    'A new price changes no token count and no reported charge. A charge keeps its own currency, is never added to an estimate, and is unknown if it is missing.',
    'A category without a rate or a count is named as missing, never free.',
  ],
  progress: 'When every stream, version and epoch has arrived, in any order, the total is exact and complete. A contradiction stays open until a higher version arrives.',
  exclusions: [
    'Authentication, tracker lookups, simultaneous storage failures and later authorized corrections outside the Runner handoff.',
    'Real provider records, currency exchange, taxes and subscription units.',
    'Limits of an account (BO-23), reserving or paying money (BO-25) and charts (BO-33).',
    'Measurements that a provider never sent. The ledger cannot know them, unless an epoch is missing.',
    'A drop of a counter that is higher again at the next reading, when the low reading never arrived.',
  ],
  tickets: {
    'V1-22-A': 'readTicket: 120 input and 30 output for one repository, noRecord for the other, compacted after the index was lost, and at least 100 and 1 after a partial removal.',
    'V1-22-B': 'add and total: 7 and 11 under event 1 give 18, a correction gives 20, and a mirror changes nothing. A failed save has no receipt.',
    'V1-22-C': 'price and readCost: a new price in USD keeps the invoice in EUR. 100 input with 40 cached at 2 and 1 for each million cost 0.00016. A missing rate is reported.',
    'V1-22-D': 'readAttempt and show: a reference opens only the attempt it was made for. Every reader shows the same numbers, and an outage shows no number. Handoff #9930 retains the original assignment across replay.',
  },
} as const

// event: one use. counter: a running total since the epoch began, where event is the order of the reading.
export type Row = {
  kind: 'event' | 'counter', provider: string, account: string | undefined, stream: string | undefined, epoch: number, event: number, version: number, tokens: number
  // Who brought it. This says nothing about what it is.
  host: string
}
export type Weaker = 'count every delivery' | 'streams share numbers' | 'accounts share numbers' | 'providers share numbers' | 'the last delivery wins' | 'the first delivery wins' |
  'an unnamed session is complete' | 'a row without an account disappears' | 'each kind is a stream' |
  'add counter readings' | 'epochs share a counter' | 'a drop is complete' | 'a missing epoch is complete' | 'a contradiction is complete' | 'a receipt before the save'
const text = (value: unknown) => typeof value === 'string' && value !== ''
const whole = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0
const streamOf = (row: Row, weaker?: Weaker) => JSON.stringify([weaker === 'each kind is a stream' ? row.kind : '', weaker === 'providers share numbers' ? '' : row.provider,
  weaker === 'accounts share numbers' ? '' : row.account, weaker === 'streams share numbers' ? '' : row.stream])
const nameOf = (row: Row, weaker?: Weaker) => JSON.stringify([row.kind, streamOf(row, weaker), weaker === 'epochs share a counter' ? 1 : row.epoch, row.event])
const equal = (a: Row, b: Row) => nameOf(a) === nameOf(b) && a.version === b.version && a.tokens === b.tokens

/** Saves one delivered row. position is its place in the ledger. Without it there is no receipt, so the host sends the row again. */
export function add(ledger: readonly Row[], row: Row, saved: boolean, weaker?: Weaker): { ledger: readonly Row[], position?: number, refused?: true } {
  if (!text(row.provider) || row.account === '' || row.stream === '' ||
    ![row.epoch, row.event, row.version].every(value => whole(value) && value > 0) || !whole(row.tokens)) return { ledger, refused: true }
  const first = weaker === 'count every delivery' ? -1 : ledger.findIndex(old => equal(old, row))
  if (first >= 0) return { ledger, position: first + 1 }
  if (!saved) return { ledger, ...(weaker === 'a receipt before the save' && { position: ledger.length + 1 }) }
  return { ledger: [...ledger, row], position: ledger.length + 1 }
}

// The rows that count: for each event the highest version, unless two hosts disagree about it.
function settled(rows: readonly Row[], gaps: Set<string>, weaker?: Weaker) {
  return [...Map.groupBy(rows, row => nameOf(row, weaker)).values()].flatMap(copies => {
    const latest = Math.max(...copies.map(({ version }) => version))
    const best = weaker === 'the last delivery wins' ? [copies.at(-1)!] : weaker === 'the first delivery wins' ? [copies[0]] : copies.filter(({ version }) => version === latest)
    if (new Set(best.map(row => row.tokens)).size === 1) return [best[0]]
    if (weaker !== 'a contradiction is complete') gaps.add('contradiction')
    return []
  })
}

// A counter reading includes everything before it in its epoch, so each epoch gives its highest reading.
function counted(all: readonly Row[], rows: readonly Row[], gaps: Set<string>, weaker?: Weaker) {
  let tokens = 0
  for (const list of Map.groupBy(rows, ({ epoch }) => epoch).values()) {
    const readings = [...list].sort((a, b) => a.event - b.event)
    if (readings.some((row, i) => i > 0 && row.tokens < readings[i - 1].tokens) && weaker !== 'a drop is complete') gaps.add('counter dropped')
    tokens += Math.max(...readings.map(row => row.tokens))
  }
  const epochs = all.map(({ epoch }) => epoch)
  if (Math.max(...epochs) > new Set(epochs).size && weaker !== 'a missing epoch is complete') gaps.add('missing epoch')
  return tokens
}

/** The total of the first rows of the ledger. Tokens that cannot be placed are left out, and then the total is not complete. */
export function total(ledger: readonly Row[], snapshot = ledger.length, weaker?: Weaker) {
  const rows = ledger.slice(0, snapshot), gaps = new Set<string>(), sum = (list: readonly Row[]) => list.reduce((all, row) => all + row.tokens, 0)
  if (weaker === 'count every delivery') return { tokens: sum(rows), complete: true, gaps: [] }
  if (rows.some(row => row.stream === undefined) && weaker !== 'an unnamed session is complete') gaps.add('unnamed session')
  if (rows.some(row => row.account === undefined) && weaker !== 'a row without an account disappears') gaps.add('unknown account')
  const named = rows.filter(row => row.stream !== undefined && row.account !== undefined)
  let tokens = 0
  for (const stream of Map.groupBy(named, row => streamOf(row, weaker)).values()) {
    const kinds = [...Map.groupBy(stream, ({ kind }) => kind)].map(([kind, list]) => {
      const rows = settled(list, gaps, weaker)
      return kind === 'event' || weaker === 'add counter readings' ? sum(rows) : counted(list, rows, gaps, weaker)
    })
    // Both kinds measure the same session, so they are not added.
    if (kinds.length > 1) gaps.add('two kinds')
    tokens += Math.max(...kinds)
  }
  return { tokens, complete: !gaps.size, gaps: [...gaps].sort() }
}

type Cell = { input: number, output: number, reported: string | null, gaps: readonly string[] }
export type Repository = { id: string, index: ReadonlyMap<string, string> | null, cells: ReadonlyMap<string, Cell>, compacted: boolean }
type TicketWeaker = 'read before asking' | 'a lost index is no record' | 'a missing cell is no record' | 'hide the gaps' | 'trust the row that is left' | 'an outage is no record' | 'access to any repository'
/** What one ticket used in one repository, or why there is no number. */
export function readTicket(repository: Repository | undefined, permits: (repository: string) => boolean, identifier: string, weaker?: TicketWeaker) {
  if (!repository?.id) return weaker === 'an outage is no record' ? 'noRecord' : 'unavailable'
  const permitted = permits(repository.id) === true || (weaker === 'access to any repository' && permits('B') === true)
  if (!permitted && weaker !== 'read before asking') return 'forbidden'
  if (!repository.index) return weaker === 'a lost index is no record' ? 'noRecord' : 'compacted'
  const id = repository.index.get(identifier), cell = id === undefined ? undefined : repository.cells.get(id)
  if (id === '') return 'unavailable'
  if (!cell) return repository.compacted !== false && weaker !== 'a missing cell is no record' ? 'compacted' : 'noRecord'
  if (!whole(cell.input) || !whole(cell.output) || !Array.isArray(cell.gaps)) return 'unavailable'
  // The removed part may have belonged to this ticket.
  const complete = (!cell.gaps.length || weaker === 'hide the gaps') && (repository.compacted === false || weaker === 'trust the row that is left')
  return { repository: repository.id, id: id!, input: cell.input, output: cell.output, reported: cell.reported, complete }
}
type Answer = ReturnType<typeof readTicket>
/** What the command line, the page and the budget reader print. An answer without a number never becomes zero. */
export const show = (answer: Answer) => typeof answer === 'string' ? answer :
  answer.input + ' in, ' + answer.output + ' out' + (answer.complete ? '' : ' at least') + ', charged ' + (answer.reported ?? 'unknown')

const scopeFields = ['project', 'provider', 'run', 'attempt', 'account', 'unit', 'snapshot'] as const
type Field = typeof scopeFields[number]
export type Scope = Record<Field, string>
/** The full identity of one attempt as one text. */
export const referenceOf = (scope: Scope) => JSON.stringify(scopeFields.map(field => scope[field]))
/** The charge of exactly one attempt. actual null: the charge is unknown. complete false: something is missing. */
export function readAttempt(reference: string, evidence: readonly { scope: Scope, actual: string | null, complete: boolean }[],
  permitted: (project: string) => boolean, ignored?: Field | 'gaps' | 'access' | 'evidence without a name') {
  let parts: unknown
  try { parts = JSON.parse(reference) } catch { return 'unavailable' }
  if (!Array.isArray(parts) || parts.length !== scopeFields.length || !parts.every(text)) return 'unavailable'
  if (permitted(parts[0]) !== true && ignored !== 'access') return 'forbidden'
  const found = evidence.filter(({ scope }) => scopeFields.every((field, i) => scope[field] === parts[i] || field === ignored))
  // It lacks a part of its name, and the rest fits. Nobody can say that it is about something else.
  const unclear = evidence.some(({ scope }) => scopeFields.some(field => !text(scope[field])) &&
    scopeFields.every((field, i) => !text(scope[field]) || scope[field] === parts[i]))
  if (unclear && ignored !== 'evidence without a name') return { complete: false as const }
  if (!found.length) return 'unavailable'
  // The same evidence from a second host is no contradiction.
  const sums = new Set(found.map(({ actual, complete }) => JSON.stringify([actual ?? null, complete === true])))
  if (sums.size > 1 || ((!text(found[0].actual) || found[0].complete !== true) && ignored !== 'gaps')) return { complete: false as const }
  return { ...found[0].scope, usageRef: reference, actual: found[0].actual ?? '0', complete: true as const }
}

type Category = 'input' | 'cached' | 'output'
export type Tokens = Record<Category, number | undefined>
/** The estimated price, with each category that has no rate or count. Integers only, at most twelve digits after the point. */
export function price(tokens: Tokens, rates: Partial<Record<Category, bigint>>, weaker?: 'a missing rate is free' | 'cached is extra' | 'cached at the full rate' | 'an unknown count is zero') {
  const zero = weaker === 'an unknown count is zero' ? 0 : undefined
  const input = tokens.input ?? zero, cached = tokens.cached ?? zero, output = tokens.output ?? zero
  if (Object.values(rates).some(rate => rate !== undefined && rate < 0n) || [input, cached, output].some(value => value !== undefined && !whole(value)) ||
    (input !== undefined && cached !== undefined && cached > input)) return 'invalid'
  // Cached input is a part of the input. If that part is unknown, neither part has a price.
  const parts: [Category, number | undefined][] = [['input', input === undefined || cached === undefined ? undefined : weaker === 'cached is extra' ? input : input - cached],
    ['cached', cached], ['output', output]]
  let sum = 0n
  const missing: Category[] = []
  for (const [name, amount] of parts) {
    const rate = weaker === 'cached at the full rate' && name === 'cached' ? rates.input : rates[name]
    if (amount === undefined || (amount > 0 && rate === undefined && weaker !== 'a missing rate is free')) missing.push(name)
    else sum += BigInt(amount) * (rate ?? 0n)
  }
  const digits = sum.toString().padStart(13, '0')
  return { estimate: (digits.slice(0, -12) + '.' + digits.slice(-12)).replace(/\.?0+$/, ''), complete: !missing.length, missing }
}

export type Money = { currency: string, amount: string }
export type Rates = { currency: string, rates: Partial<Record<Category, bigint>> }
export type Cost = { tokens: Tokens, invoice: Money | null }
type CostWeaker = 'a missing invoice shows the estimate' | 'a read adds the estimate to the invoice' | 'the invoice takes the new currency'
const isMoney = (value: Money | null | undefined) => !!value && text(value.currency) && /^\d+(\.\d+)?$/.test(value.amount)

/** The invoice and the estimate of one record, side by side. A read or a new price never changes what is saved. */
export function readCost(saved: Cost, table: Rates, weaker?: CostWeaker) {
  const result = price(saved.tokens, table.rates)
  if (result === 'invalid' || !text(table.currency)) return { saved, shown: 'invalid' as const }
  const estimate = { currency: table.currency, amount: result.estimate, complete: result.complete }
  let reported = isMoney(saved.invoice) ? saved.invoice : null, next = saved
  if (weaker === 'a missing invoice shows the estimate') reported ??= { currency: estimate.currency, amount: estimate.amount }
  if (reported && weaker === 'the invoice takes the new currency') reported = { ...reported, currency: table.currency }
  if (reported && weaker === 'a read adds the estimate to the invoice') {
    reported = { ...reported, amount: String(Number(reported.amount) + Number(estimate.amount)) }
    next = { ...saved, invoice: reported }
  }
  return { saved: next, shown: { tokens: saved.tokens, reported, estimate } }
}

const row = (stream: string | undefined, tokens: number, more: Partial<Row> = {}): Row => ({ kind: 'event', provider: 'p1', account: 'P', stream, epoch: 1, event: 1, version: 1, tokens,
  host: 'm1', ...more })
const counter = (tokens: number, more: Partial<Row> = {}) => row('c', tokens, { kind: 'counter', ...more })
function fill(rows: readonly Row[]) {
  let ledger: readonly Row[] = []
  const positions = rows.map(item => { const next = add(ledger, item, true); ledger = next.ledger; return next.position })
  return { ledger, positions, ...total(ledger) }
}
const scope: Scope = { project: 'garden', provider: 'p1', run: 'r1', attempt: 'a1', account: 'P', unit: 'request', snapshot: 's9' }
const aiur = (more: Partial<Repository> = {}): Repository => ({ id: 'A', index: new Map([['5698', 't1']]), compacted: false,
  cells: new Map([['t1', { input: 120, output: 30, reported: '0.42', gaps: [] }]]), ...more })
const million = 1_000_000n, own = () => true

test('BO-22 allowed: two sessions give 18, a correction gives 20, and a counter gives 130010 over two epochs', () => {
  const seven = row('s1', 7), eleven = row('s2', 11)
  assert.deepEqual(fill([seven, eleven, { ...seven, host: 'm2' }]), { ledger: [seven, eleven], positions: [1, 2, 1], tokens: 18, complete: true, gaps: [] })
  assert.equal(fill([seven, eleven, seven, row('s1', 9, { version: 2 })]).tokens, 20)
  const readings = [counter(120_000), counter(130_000, { version: 2 }), counter(130_000, { version: 2, host: 'm2' })]
  assert.deepEqual([fill(readings).tokens, fill([...readings, counter(10, { epoch: 2 })]).tokens], [130_000, 130_010])
  // One turn with two tool calls has one event, so it counts once.
  assert.equal(fill([row('s1', 500), row('s1', 500)]).tokens, 500)
  assert.deepEqual(price({ input: 100, cached: 40, output: 0 }, { input: 2n * million, cached: million, output: 8n * million }), { estimate: '0.00016', complete: true, missing: [] })
  const other = aiur({ id: 'B', index: new Map([['9000', 't9']]), cells: new Map() })
  assert.deepEqual([show(readTicket(aiur(), own, '5698')), readTicket(other, own, '5698')], ['120 in, 30 out, charged 0.42', 'noRecord'])
})

test('BO-22 refused: no access, a lost index, an outage, another project, a missing rate and rows without an identity', () => {
  assert.deepEqual([readTicket(aiur(), id => id === 'B', '5698'), readTicket(aiur({ index: null, compacted: true }), own, '5698'), show(readTicket(undefined, own, '5698'))],
    ['forbidden', 'compacted', 'unavailable'])
  const evidence = [{ scope, actual: '3', complete: true }]
  assert.deepEqual(readAttempt(referenceOf(scope), evidence, own), { ...scope, usageRef: referenceOf(scope), actual: '3', complete: true })
  assert.equal(readAttempt(referenceOf({ ...scope, project: 'yard' }), evidence, own), 'unavailable')
  assert.equal(readAttempt(referenceOf({ ...scope, account: '' }), evidence, own), 'unavailable')
  for (const actual of [null, undefined as unknown as string, '']) assert.deepEqual(readAttempt(referenceOf(scope), [{ scope, actual, complete: true }], own), { complete: false })
  assert.deepEqual(readAttempt(referenceOf(scope), [...evidence, ...evidence], own), readAttempt(referenceOf(scope), evidence, own))
  assert.deepEqual([readAttempt('r1/a1', evidence, own), readAttempt('{}', evidence, own), readAttempt('["garden"]', evidence, own)], ['unavailable', 'unavailable', 'unavailable'])
  // A reference with one part too many names nothing.
  assert.equal(readAttempt(JSON.stringify([...JSON.parse(referenceOf(scope)), 'more']), evidence, own), 'unavailable')
  // A record without one of its fields is unknown, not empty.
  const lacks = (more: object) => readTicket(aiur(more as Partial<Repository>), own, '5698')
  assert.deepEqual([lacks({ compacted: undefined, cells: new Map() }),
    lacks({ cells: new Map([['t1', { input: 1, output: 1, reported: null }]]) }), lacks({ id: '' }), lacks({ index: new Map([['5698', '']]) })],
    ['compacted', 'unavailable', 'unavailable', 'unavailable'])
  // After a partial removal a number that is left, a missing number, no record and no access stay apart.
  const left = { cells: new Map([['t1', { input: 100, output: 1, reported: null, gaps: [] }]]), compacted: true }
  assert.deepEqual([show(lacks(left)), show(lacks({ ...left, compacted: undefined })), show(lacks({ ...left, compacted: false })), lacks({ ...left, cells: new Map() }),
    lacks({ cells: new Map() }), readTicket(aiur(left), () => false, '5698')],
    ['100 in, 1 out at least, charged unknown', '100 in, 1 out at least, charged unknown', '100 in, 1 out, charged unknown', 'compacted', 'noRecord', 'forbidden'])
  assert.equal(price({ input: 1, cached: 0, output: 0 }, { input: -1n }), 'invalid')
  assert.deepEqual(price({ input: 1, cached: 0, output: 0 }, { input: 0n }), { estimate: '0', complete: true, missing: [] })
  assert.deepEqual(price({ input: 100, cached: 40, output: 0 }, { input: 2n * million }), { estimate: '0.00012', complete: false, missing: ['cached'] })
  assert.deepEqual([price({ input: 100, cached: undefined, output: 0 }, { input: 1n, cached: 1n }), price({ input: 1, cached: 2, output: 0 }, {})],
    [{ estimate: '0', complete: false, missing: ['input', 'cached'] }, 'invalid'])
  for (const bad of [row('', 7), row('s1', -1), row('s1', 7, { account: '' }), row('s1', 7, { version: 0 })]) assert.deepEqual(add([], bad, true), { ledger: [], refused: true })
})

test('BO-22 recovery: a failed save, a lost receipt, an unnamed session, a drop and an old snapshot', () => {
  const seven = row('s1', 7), failed = add([], seven, false)
  assert.deepEqual(failed, { ledger: [] })
  const saved = add(failed.ledger, seven, true)
  assert.deepEqual([saved.position, add(saved.ledger, { ...seven, host: 'm2' }, true)], [1, { ledger: saved.ledger, position: 1 }])
  assert.deepEqual([fill([seven, row(undefined, 11)]).tokens, fill([seven, row(undefined, 11)]).gaps], [7, ['unnamed session']])
  assert.deepEqual(fill([counter(130), counter(40, { event: 2 })]).gaps, ['counter dropped'])
  // The same total again is no drop.
  assert.deepEqual(fill([counter(130), counter(130, { event: 2 })]).gaps, [])
  assert.deepEqual(fill([counter(10, { epoch: 2 })]).gaps, ['missing epoch'])
  // One host reports the session as events and another one as a counter. It was used once.
  for (const rows of [[seven, row('s1', 7, { kind: 'counter' })], [row('s1', 12, { kind: 'counter' }), seven]])
    assert.deepEqual([fill(rows).tokens, fill(rows).gaps], [Math.max(...rows.map(({ tokens }) => tokens)), ['two kinds']])
  // Two hosts disagree about one version. A higher version settles it.
  const conflict = [seven, row('s1', 8)]
  assert.deepEqual([fill(conflict).gaps, fill([...conflict].reverse()).tokens, fill([...conflict, row('s1', 9, { version: 2 })]).tokens], [['contradiction'], 0, 9])
  const { ledger } = fill([seven, row('s2', 11), row('s1', 9, { version: 2 })])
  assert.deepEqual([total(ledger, 2).tokens, total(ledger).tokens], [18, 20])
})

const deliveries: readonly [name: string, item: Row, saved: boolean][] = [
  ['s1', row('s1', 7), true], ['s1', row('s1', 7, { host: 'm2' }), true], ['s1 unsaved', row('s1', 7), false], ['s1 other', row('s1', 8), true], ['s1 corrected', row('s1', 9, { version: 2 }), true],
  ['s1 as counter', row('s1', 7, { kind: 'counter' }), true], ['s2', row('s2', 11), true],
  ['account Q', row('s1', 5, { account: 'Q' }), true], ['provider 2', row('s1', 6, { provider: 'p2' }), true], ['unnamed', row(undefined, 3), true],
  ['no account', row('s1', 4, { account: undefined }), true],
  ['c', counter(120), true], ['c corrected', counter(130, { version: 2 }), true], ['c lower', counter(125, { event: 2 }), true], ['c epoch 2', counter(10, { epoch: 2 }), true],
]
function histories(weaker?: Weaker, stopAt?: string) {
  const faults = new Set<string>(), gaps = new Set<string>()
  let count = 0, complete = 0
  function visit(ledger: readonly Row[], had: ReadonlySet<string>, depth: number) {
    if (stopAt && faults.has(stopAt)) return
    count++
    const result = total(ledger, ledger.length, weaker)
    // What really was used, from the names of the deliveries. The code above never sees these names.
    const contradiction = had.has('s1') && had.has('s1 other') && !had.has('s1 corrected')
    const events = had.has('s1 corrected') ? 9 : contradiction ? 0 : had.has('s1') ? 7 : had.has('s1 other') ? 8 : 0
    // The same session as events and as a counter. It was used once.
    const both = had.has('s1 as counter') && ['s1', 's1 other', 's1 corrected'].some(name => had.has(name)), s1 = Math.max(events, had.has('s1 as counter') ? 7 : 0)
    const reading = had.has('c corrected') ? 130 : had.has('c') ? 120 : 0, last = had.has('c lower') ? 125 : 0
    const used = s1 + (had.has('s2') ? 11 : 0) + (had.has('account Q') ? 5 : 0) + (had.has('provider 2') ? 6 : 0) + Math.max(reading, last) + (had.has('c epoch 2') ? 10 : 0)
    const unsure = contradiction || both || had.has('unnamed') || had.has('no account') || (last > 0 && reading > last) || (had.has('c epoch 2') && !reading && !last)
    if (result.tokens !== used) faults.add('wrong total')
    if (result.complete === unsure) faults.add(unsure ? 'false completeness' : 'doubt without reason')
    if (result.complete) complete++
    for (const gap of result.gaps) gaps.add(gap)
    if (depth === 4) return
    for (const [name, item, saved] of deliveries) {
      const next = add(ledger, item, saved, weaker), known = saved || had.has('s1')
      if ((next.position !== undefined) !== known) faults.add('false receipt')
      if (next.position !== undefined && next.ledger[next.position - 1]?.tokens !== item.tokens) faults.add('false receipt')
      visit(next.ledger, saved ? new Set([...had, name]) : had, depth + 1)
    }
  }
  visit([], new Set(), 0)
  return { count, complete, gaps: [...gaps].sort(), faults }
}

test('BO-22 bounded: every order of up to four deliveries gives the real total or says what is missing', () => {
  const { count, complete, gaps, faults } = histories()
  assert.deepEqual([...faults], [])
  assert.deepEqual([count, complete, gaps], [54_241, 18_633, ['contradiction', 'counter dropped', 'missing epoch', 'two kinds', 'unknown account', 'unnamed session']])
})

function tickets(weaker?: TicketWeaker) {
  const counts: Record<string, number> = {}, faults = new Set<string>()
  for (const found of [true, false]) for (const permitted of [true, false]) for (const index of ['has it', 'lacks it', 'lost'] as const) for (const cell of ['good', 'broken', 'absent'] as const)
    for (const compacted of [true, false]) for (const gap of [true, false]) {
      const cells: Repository['cells'] = new Map(cell === 'absent' ? [] : [['t1', { input: cell === 'broken' ? NaN : 120, output: 30, reported: null, gaps: gap ? ['one hour'] : [] }]])
      const saved = index === 'lost' ? null : new Map([[index === 'has it' ? '5698' : '9000', 't1']])
      const result = readTicket(found ? aiur({ index: saved, cells, compacted }) : undefined, id => id === (permitted ? 'A' : 'B'), '5698', weaker)
      const name = typeof result === 'string' ? result : result.complete ? 'complete' : 'partial'
      counts[name] = (counts[name] ?? 0) + 1
      if (found && !permitted && result !== 'forbidden') faults.add('seen without access')
      if (result === 'noRecord' && (!found || index === 'lost' || compacted)) faults.add('unknown shown as none')
      if (typeof result !== 'string' && (index !== 'has it' || cell !== 'good' || result.input !== 120)) faults.add('wrong number')
      if (name === 'complete' && gap) faults.add('gap hidden')
      if (name === 'complete' && compacted) faults.add('removal hidden')
      if (name === 'partial' && !gap && !compacted) faults.add('doubt without reason')
      if (typeof result === 'string' && found && permitted && index === 'has it' && cell === 'good') faults.add('number lost')
      if (typeof result === 'string' && /\d/.test(show(result))) faults.add('unknown shown as number')
    }
  return { counts, faults }
}
function attempts(ignored?: Parameters<typeof readAttempt>[3]) {
  const counts: Record<string, number> = {}, faults = new Set<string>()
  for (let mask = 0; mask < 128; mask++) for (const access of [true, false]) for (const kind of ['full', 'no charge', 'partial', 'twice', 'and one without an account'] as const) {
    const other = Object.fromEntries(scopeFields.map((field, i) => [field, scope[field] + (mask & 1 << i ? '!' : '')])) as Scope
    const unnamed = { scope: { ...other, account: undefined as unknown as string }, actual: '9', complete: true }
    const record = { scope: other, actual: kind === 'no charge' ? null : '3', complete: kind !== 'partial' }
    const result = readAttempt(referenceOf(scope), kind === 'twice' ? [record, { ...record, actual: '4' }] : kind === 'and one without an account' ? [record, unnamed] : [record], () => access, ignored)
    const name = typeof result === 'string' ? result : result.complete ? 'complete' : 'incomplete'
    counts[name] = (counts[name] ?? 0) + 1
    if (!access && result !== 'forbidden') faults.add('seen without access')
    if (name === 'complete' && mask) faults.add('charge of another attempt')
    if (name === 'complete' && kind !== 'full') faults.add('false completeness')
    if (access && !mask && kind === 'full' && name !== 'complete') faults.add('charge lost')
  }
  return { counts, faults }
}
function prices(weaker?: Parameters<typeof price>[2]) {
  const amounts = [undefined, 0, 1, 40, 100], faults = new Set<string>(), counts: Record<string, number> = { invalid: 0, complete: 0, partial: 0 }
  for (const input of amounts) for (const cached of amounts) for (const output of amounts) for (let mask = 0; mask < 8; mask++) {
    const rates = { ...(mask & 1 && { input: 2n * million }), ...(mask & 2 && { cached: million }), ...(mask & 4 && { output: 8n * million }) }, tokens = { input, cached, output }
    const result = price(tokens, rates, weaker)
    if (result === 'invalid') { counts.invalid++; if (!(cached! > input!)) faults.add('refused without reason'); continue }
    counts[result.complete ? 'complete' : 'partial']++
    if (!result.complete) { assert.ok(result.missing.length); continue }
    // A complete price is the price of each single token, one after the other.
    if (input === undefined || cached === undefined || output === undefined) { faults.add('unknown count priced'); continue }
    let micros = 0
    for (let i = 0; i < input; i++) micros += i < cached ? mask & 2 ? 1 : NaN : mask & 1 ? 2 : NaN
    for (let i = 0; i < output; i++) micros += mask & 4 ? 8 : NaN
    if (Number.isNaN(micros)) faults.add('free without a rate')
    else if (Math.round(Number(result.estimate) * 1e6) !== micros) faults.add('wrong price')
  }
  return { counts, faults }
}

test('BO-22 bounded: every ticket read, attempt read and price of the domain', () => {
  const all = [tickets(), attempts(), prices()]
  assert.deepEqual(all.flatMap(({ faults }) => [...faults]), [])
  assert.deepEqual(all.map(({ counts }) => counts), [{ compacted: 20, complete: 1, forbidden: 36, noRecord: 8, partial: 3, unavailable: 76 },
    { complete: 1, forbidden: 640, incomplete: 5, unavailable: 634 }, { complete: 95, invalid: 240, partial: 665 }])
})

// Every order of up to four reads with two rate tables. The invoice is a separate fact in its own currency.
function costs(weaker?: CostWeaker) {
  const tables = { old: { currency: 'USD', rates: { input: 2n * million, cached: million, output: 0n } }, new: { currency: 'USD', rates: { input: 4n * million, cached: 2n * million, output: 0n } } }
  const expected = { old: '0.00016', new: '0.00032' }, faults = new Set<string>()
  let reads = 0
  for (const invoice of [null, { currency: 'EUR', amount: '0.42' }, { currency: 'EUR', amount: '0' }, { currency: 'USD', amount: '0.42' }]) {
    const visit = (saved: Cost, depth: number) => {
      for (const name of depth === 4 ? [] : ['old', 'new'] as const) {
        const { saved: next, shown } = readCost(saved, tables[name], weaker)
        reads++
        assert.ok(shown !== 'invalid')
        if (!invoice && shown.reported) faults.add('estimate shown as charged')
        if (invoice && (shown.reported?.amount !== invoice.amount || shown.reported.currency !== invoice.currency)) faults.add('invoice changed')
        if (shown.estimate.amount !== expected[name] || shown.estimate.currency !== 'USD') faults.add('wrong estimate')
        if (shown.tokens.input !== 100 || shown.tokens.cached !== 40 || shown.tokens.output !== 0) faults.add('tokens changed')
        visit(next, depth + 1)
      }
    }
    visit({ tokens: { input: 100, cached: 40, output: 0 }, invoice }, 0)
  }
  return { reads, faults }
}

test('BO-22 bounded: a new price changes only the estimate, however often it is read', () => {
  const { reads, faults } = costs()
  assert.deepEqual([reads, [...faults]], [120, []])
  const saved: Cost = { tokens: { input: 1, cached: 0, output: 0 }, invoice: { currency: '', amount: '1' } }, table: Rates = { currency: 'USD', rates: { input: million } }
  // An invoice without its currency or with a broken amount is unknown. A table without a currency gives no estimate.
  for (const invoice of [saved.invoice, { currency: 'EUR', amount: 'free' }, undefined as unknown as null]) {
    const { shown } = readCost({ ...saved, invoice }, table)
    assert.deepEqual(shown !== 'invalid' && [shown.reported, shown.estimate], [null, { currency: 'USD', amount: '0.000001', complete: true }])
  }
  assert.equal(readCost(saved, { ...table, currency: '' }).shown, 'invalid')
})

test('BO-22 negative control: each weaker rule breaks the promise it was meant to keep', () => {
  const ledger: Record<Weaker, string> = {
    'count every delivery': 'wrong total', 'streams share numbers': 'wrong total', 'accounts share numbers': 'wrong total', 'providers share numbers': 'wrong total',
    'the last delivery wins': 'wrong total',
    'the first delivery wins': 'wrong total', 'an unnamed session is complete': 'false completeness', 'a row without an account disappears': 'false completeness', 'each kind is a stream': 'wrong total',
    'add counter readings': 'wrong total', 'epochs share a counter': 'wrong total', 'a drop is complete': 'false completeness',
    'a missing epoch is complete': 'false completeness', 'a contradiction is complete': 'false completeness', 'a receipt before the save': 'false receipt',
  }
  for (const [weaker, fault] of Object.entries(ledger)) assert.ok(histories(weaker as Weaker, fault).faults.has(fault), weaker)
  const reads: Record<TicketWeaker, string> = {
    'read before asking': 'seen without access', 'a lost index is no record': 'unknown shown as none', 'a missing cell is no record': 'unknown shown as none',
    'hide the gaps': 'gap hidden', 'trust the row that is left': 'removal hidden', 'an outage is no record': 'unknown shown as none', 'access to any repository': 'seen without access' }
  for (const [weaker, fault] of Object.entries(reads)) assert.ok(tickets(weaker as TicketWeaker).faults.has(fault), weaker)
  for (const field of scopeFields) assert.ok(attempts(field).faults.has('charge of another attempt'), field)
  assert.ok(attempts('gaps').faults.has('false completeness') && attempts('evidence without a name').faults.has('false completeness') && attempts('access').faults.has('seen without access'))
  for (const [weaker, fault] of [['a missing rate is free', 'free without a rate'], ['cached is extra', 'wrong price'], ['cached at the full rate', 'wrong price'],
    ['an unknown count is zero', 'unknown count priced']] as const)
    assert.ok(prices(weaker).faults.has(fault), weaker)
  for (const [weaker, fault] of [['a missing invoice shows the estimate', 'estimate shown as charged'], ['a read adds the estimate to the invoice', 'invoice changed'],
    ['the invoice takes the new currency', 'invoice changed']] as const)
    assert.ok(costs(weaker).faults.has(fault), weaker)
  // The visible harm: the second session disappears, because both sessions call their first event 1.
  assert.deepEqual([total([row('s1', 7), row('s2', 7)], 2, 'streams share numbers'), total([row('s1', 7), row('s2', 7)])].map(({ tokens }) => tokens), [7, 14])
})

// One authenticated attempt. A and B are successive incarnations of the same issue.
// A fresh host sees only the durable intent and the rows saved by the Ledger.
type Evidence = { ticket: 'A' | 'B', observed: 'pinned' | 'changed' | null }
type Delivery = { evidence: Evidence, current: 'A' | 'B', result: 'offline' | 'reply lost' | 'ok' | 'denied' | 'revoked after save' }
type History = { intent?: Evidence, rows: number }
type Defect = 'infer requested release' | 'forget on outage' | 'follow reopen' | 'repeat on retry' | 'show after revocation'

/** One optional Runner handoff. A retry can reconcile the first delivery without using the ticket's new generation. */
export function handoff(history: History, delivery: Delivery, defect?: Defect) {
  const { evidence, current, result } = delivery
  const { intent: prior, rows } = history
  if (result === 'denied') return { history, answer: 'denied' }
  if ((prior?.ticket ?? current) !== evidence.ticket && defect !== 'follow reopen') return { history, answer: 'mismatch' }
  if (evidence.observed === 'changed' || (prior && prior.observed !== evidence.observed)) return { history, answer: 'new attempt' }
  const intent = defect === 'infer requested release' && !evidence.observed ? { ...evidence, observed: 'pinned' as const } : evidence
  if (result === 'offline') return { history: defect === 'forget on outage' ? history : { intent, rows }, answer: 'unavailable' }
  const saved = { intent, rows: defect === 'repeat on retry' ? rows + 1 : 1 }
  if (result === 'reply lost') return { history: saved, answer: 'unavailable' }
  if (result === 'revoked after save' && defect !== 'show after revocation') return { history: saved, answer: 'denied' }
  return { history: saved, answer: rows ? 'duplicate' : 'assigned' }
}

function checkHandoffs(defect?: Defect) {
  const faults = new Set<string>()
  let paths = 0
  const outcomes = ['offline', 'reply lost', 'ok', 'denied', 'revoked after save'] as const
  for (const observed of ['pinned', null] as const) for (const result of outcomes) {
    const original = { ticket: 'A', observed } as const
    const first = handoff({ rows: 0 }, { evidence: original, current: 'A', result }, defect)
    if (result === 'denied') {
      if (first.answer !== 'denied' || first.history.intent || first.history.rows) faults.add('unauthorized write')
      continue
    }
    const committed = result !== 'offline'
    if (first.history.intent?.ticket !== 'A') faults.add('lost intent')
    if (first.history.intent && first.history.intent.observed !== observed) faults.add('invented model')
    if (first.history.rows !== Number(committed)) faults.add('wrong commit')
    if (result === 'revoked after save' && first.answer !== 'denied') faults.add('leaked receipt')
    if ((result === 'offline' || result === 'reply lost') && first.answer !== 'unavailable') faults.add('false receipt')
    if (result === 'ok' && first.answer !== 'assigned') faults.add('missing receipt')

    for (const current of ['A', 'B'] as const) for (const retry of outcomes) {
      const state = structuredClone(first.history)
      const again = handoff(state, { evidence: original, current, result: retry }, defect)
      const eventual = handoff(again.history, { evidence: original, current, result: 'ok' }, defect)
      const secondCommit = retry !== 'offline' && retry !== 'denied'
      if (eventual.history.rows !== 1 || eventual.answer !== (committed || secondCommit ? 'duplicate' : 'assigned')) faults.add('wrong replay')
      if (eventual.history.intent?.ticket !== 'A' || eventual.history.intent?.observed !== observed) faults.add('wrong attribution')
      if ((retry === 'denied' || retry === 'revoked after save') && again.answer !== 'denied') faults.add('leaked receipt')
      for (const evidence of [
        { ...original, ticket: 'B' }, { ...original, observed: 'changed' }, { ...original, observed: observed ? null : 'pinned' },
      ] as const) {
        paths++
        const conflict = handoff(again.history, { evidence, current, result: 'ok' }, defect)
        if (conflict.history !== again.history || conflict.answer !== (evidence.ticket === 'B' ? 'mismatch' : 'new attempt')) faults.add('rebound attempt')
      }
    }
  }
  return { paths, faults }
}

test('BO-22 handoff: a replacement host can recover one assignment without moving it to a reopened ticket', () => {
  assert.deepEqual(checkHandoffs(), { paths: 240, faults: new Set() })
})

test('BO-22 handoff: missing evidence, lost intent, changed ticket, duplicate writes and stale grants each have a counterexample', () => {
  for (const [defect, fault] of [
    ['infer requested release', 'invented model'], ['forget on outage', 'lost intent'], ['follow reopen', 'rebound attempt'],
    ['repeat on retry', 'wrong replay'], ['show after revocation', 'leaked receipt'],
  ] as const) assert.ok(checkHandoffs(defect).faults.has(fault), defect)
})
