// compare.mts COMPONENTS CASE FILE : run the real component on the cases a checker printed.
// COMPONENTS is the components/ directory, or a copy with one deliberate mistake.
import assert from 'node:assert/strict'
import { createReadStream, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'

const [components, which, file] = process.argv.slice(2)
const load = (path: string) => import(join(resolve(components), path))
const upTo2 = <T,>(xs: T[]): T[][] => [[], ...xs.map(a => [a]), ...xs.flatMap(a => xs.map(b => [a, b]))]
const bools = [false, true]
let checked = 0, differences = 0, first = ''
function same(actual: unknown, expected: unknown, input: () => unknown) {
  checked++
  if (JSON.stringify(actual) === JSON.stringify(expected)) return
  if (++differences === 1) first = JSON.stringify({ input: input(), actual, expected })
}

// Every input of ReviewLinks.table: rules, links, PR, assignment, defaults and proofs.
async function review() {
  const { evaluateReview } = await load('review-policy/policy.ts')
  const table = readFileSync(file, 'utf8').split('\n').filter(l => /^[01]+$/.test(l)).join('')
  const rules = upTo2([41, 42].flatMap(t => [undefined, 17, 18].flatMap(pr =>
    bools.map(q => ({ ticket: String(t), pr, mode: q ? 'required' : 'off' })))))
  const links = upTo2(['R', 'S'].flatMap(repository => ['41', '42'].map(ticket => ({ repository, ticket }))))
  let at = 0
  for (const tickets of rules) for (const linked of links) for (const pr of [17, 18])
    for (const ticket of [undefined, '41', '42']) for (const d of bools) for (const humanOnly of bools) for (const outside of bools) {
      const input = (approved: boolean, self: boolean) => ({
        repository: 'R', pr, head: 'H', policyRev: 'P', ticket, linked, author: 'worker',
        policy: { repository: 'R', revision: 'P', mode: d ? 'required' : 'off', humanOnly, owner: 'owner', humans: ['owner'], tickets },
        provenance: outside ? 'fork' : 'internal', coverage: { reviews: true, threads: true, findings: true },
        approvals: approved ? [{ by: 'owner', head: 'H' }] : [], ...(self && { attestedHead: 'H', handoffHead: 'H' }) })
      same(evaluateReview(input(false, false)).requiresHuman, table[at++] === '1', () => input(false, false))
      for (const a of bools) for (const s of bools)
        same(evaluateReview(input(a, s)).reasons.length === 0, table[at++] === '1', () => input(a, s))
    }
  assert.equal(at, table.length)
}

// Every observation list of AssessRows.table, then repeated and contradictory identities.
async function evidence() {
  const { assess } = await load('group-testing/src/assess.ts')
  const table = readFileSync(file, 'utf8').split('\n').filter(l => /^[pfu]+$/.test(l)).join('')
  const need = { operation: 'run', environment: 'E1', kind: 'model', checkRef: 'C5' }
  const scopes = [{ id: need, digest: 'D7' }, { id: need, digest: 'D6' }, { id: { ...need, environment: 'E2' }, digest: 'D7' },
    { id: { ...need, kind: 'live' }, digest: 'D7' }, { id: { ...need, checkRef: 'C4' }, digest: 'D7' }]
  const rows = (id: number, where: typeof scopes, orders: (number | undefined)[], producers: number[], proofs: string[]) =>
    where.flatMap(s => orders.flatMap(order => producers.flatMap(p => [1, 2].flatMap(a => ['pass', 'fail', 'unknown'].flatMap(result =>
      proofs.map(proof => ({ observationId: 'o' + id, ...s, producer: 'p' + p, attempt: 'a' + a, ...(order !== undefined && { order }), result, evidence: proof })))))))
  const wide = (id: number) => rows(id, scopes, [undefined, 0, 1], [1, 2], ['', 'e8', 'e9'])
  const narrow = (id: number) => rows(id, scopes.slice(0, 1), [undefined, 0, 1, 2], [1], ['e8', 'e9'])
  const run = (observations: object[]) => {
    const report = assess({ digest: 'D7', required: [need], observations })
    if (typeof report === 'string') return report
    const found = ['passed', 'failed', 'unverified'].filter(k => report[k].length)
    return found.length === 1 && report[found[0]].length === 1 ? found[0][0] : 'not one verdict'
  }
  let at = 0
  const check = (list: object[]) => same(run(list), table[at++], () => list)
  check([])
  const second = wide(2), third = narrow(2), fourth = narrow(3)
  for (const a of wide(1)) { check([a]); for (const b of second) check([a, b]) }
  for (const a of narrow(1)) for (const b of third) for (const c of fourth) check([a, b, c])
  assert.equal(at, table.length)
  // One identity: an exact repeat adds nothing, any difference is invalid.
  const first = wide(1)
  first.forEach((a, i) => first.forEach((b, j) => same(run([a, b]), i === j ? run([a]) : 'invalid_evidence', () => [a, b])))
}

// Every state TLC reached in ClaimGrants, with every one of its ten requests.
async function claims() {
  const { claim } = await load('work-claims/src/claim.ts')
  const files = [['1'], ['1', '2'], ['3']]
  const op = (work: number, holder: number, gen: number, ttlMs: number, action: string, scopes: string[], child?: string) =>
    ({ repoId: 'R', workKey: 'w' + work, holder: 'h' + holder, expectedGeneration: String(gen), ttlMs, action, scopes, ...(child && { child }) })
  const ops = [op(1, 1, 0, 2, 'acquire', ['1']), op(1, 2, 0, 2, 'acquire', ['1']), op(2, 2, 0, 2, 'acquire', ['2', '1']),
    op(1, 2, 1, 2, 'acquire', ['1']), op(3, 2, 0, 1, 'acquire', ['3']), op(1, 1, 1, 2, 'release', ['1']), op(1, 2, 1, 2, 'release', ['1']),
    op(2, 2, 1, 1, 'acquire', ['1'], 'k8'), op(2, 2, 1, 1, 'acquire', ['1'], 'k9'), op(2, 2, 1, 1, 'acquire', ['2'], 'k10')]
    .map((request, i) => ({ ...request, op: 'op' + (i + 1) }))
  type State = { now: number, gen: number[], holder: number[], exp: number[], kids: number[], receipts: number[][] }
  const current = which === 'claims-current'
  const empty = () => ({ leases: new Map(), receipts: new Map(), observedAtMs: undefined as number | undefined })
  const inputs = ops.map(o => {
    const state = empty()
    claim(o, { transact: (_: string, decide: Function) => decide(state, 0) })
    return state.receipts.get(o.op).input
  })
  const answer = ([kind, gen, exp]: number[]) => kind === 1 ? { generation: String(gen), expiresAtMs: exp } : 'lost'
  // Kids 8–10 each have one operation. Their original receipts retain the promised
  // expiry even when the parent is later released.
  const child = (s: State, i: number) => {
    const scopes = ops[i].scopes
    if (!current) return scopes
    const grant = answer(s.receipts[i])
    assert(grant !== 'lost', 'modeled child lacks a grant')
    return { ...grant, scopes }
  }
  const build = (s: State) => {
    const state = empty()
    if (current) state.observedAtMs = s.now
    s.gen.forEach((g, w) => g && state.leases.set('w' + (w + 1), { generation: String(g), expiresAtMs: s.exp[w], holder: 'h' + s.holder[w],
      scopes: files[w], children: new Map(w === 1 ? s.kids.flatMap((k, i) => k ? [['k' + (i + 8), child(s, i + 7)]] : []) : []) }))
    s.receipts.forEach((r, i) => r[0] && state.receipts.set(ops[i].op, { input: inputs[i], result: answer(r) }))
    return state
  }
  // Maps have no fixed order between equal states.
  const plain = (state: ReturnType<typeof empty>) => JSON.stringify([...state.leases].map(([k, l]) => [k, l.generation, l.expiresAtMs, l.holder, l.scopes,
    [...l.children].sort()]).sort()) + JSON.stringify([...state.receipts].map(([k, r]) => [k, r.input, r.result]).sort())
  const states = new Map<string, State>(), next = new Map<string, string[]>()
  const list = (text: string) => JSON.parse(text.replaceAll('<<', '[').replaceAll('>>', ']'))
  for await (const line of createInterface({ input: createReadStream(file) })) {
    const edge = /^(-?\d+) -> (-?\d+) /.exec(line)
    if (edge) { next.set(edge[1], [...next.get(edge[1]) ?? [], edge[2]]); continue }
    const node = /^(-?\d+) \[label="(.*?)"/.exec(line)
    if (!node) continue
    const values = Object.fromEntries(node[2].replaceAll('\\n', '\n').replaceAll('\\\\', '\\').split(/\n?\/\\ /).filter(Boolean)
      .map(part => part.split(' = ')).map(([k, v]) => [k.trim(), k.trim() === 'pending' ? 0 : list(v.trim())]))
    states.set(node[1], values as State)
  }
  for (const [id, s] of states) {
    const allowed = new Map((next.get(id) ?? []).filter(to => states.get(to)!.now === s.now).map(to => [plain(build(states.get(to)!)), to]))
    ops.forEach((request, i) => {
      const state = build(s), before = plain(state)
      const result = claim(request, { transact: (_: string, decide: Function) => decide(state, s.now) })
      if (current) assert.equal(state.observedAtMs, s.now)
      const to = s.receipts[i][0] ? (plain(state) === before ? s : undefined) : states.get(allowed.get(plain(state)) ?? '')
      // The request itself must have saved a receipt. A replay of another request also leaves the state as it was.
      const saved = to?.receipts[i][0] ? to.receipts[i] : undefined
      same(saved ? result : 'state the model does not reach', saved ? answer(saved) : 'a modeled state', () => ({ state: s, request }))
    })
  }
  assert.equal(states.size, 92_608, 'not the complete ClaimGrants graph')
  console.log(states.size + ' states')
}

// The real SQLite statements of reserveAttempt. Another caller runs before any statement.
async function attempts() {
  const { reserveAttempt } = await load('group-runner/src/attempt.ts')
  const dir = mkdtempSync(join(tmpdir(), 'aiur-attempt-'))
  const scope = { work: 'W', generation: '1', child: 'C' }, intent = { key: 'K', intentDigest: 'I', coordinated: scope }
  const payload = (n: number) => ({ inputHash: 'payload' + n, revision: 'r', deadlineMs: 9, limitRef: 'l' })
  type Call = { reserve?: true, payload?: number, granted?: boolean }
  let round = 0
  function trial(calls: Call[], pauses: number[], retryRevoked: boolean) {
    const path = join(dir, 'db' + round++)
    const open = calls.map(() => new DatabaseSync(path))
    const attempt = calls.some(c => c.reserve) ? undefined : reserveAttempt(intent, open[0]).attempt
    const id = () => attempt ?? (new DatabaseSync(path).prepare('SELECT attempt FROM attempts').get() as { attempt: string }).attempt
    const answers: unknown[] = []
    let left = false
    const invoke = (i: number, db: unknown, granted = calls[i].granted ?? true) => calls[i].reserve ? reserveAttempt(intent, db)
      : reserveAttempt(intent, db, { attempt: id(), payload: payload(calls[i].payload!), grant: { ...scope, attempt: id(), owned: granted, holdsClear: true, host: true, spend: true } })
    // Caller i runs completely before statement pauses[i - 1] of caller i - 1.
    function start(i: number) {
      let step = 0
      const pause = () => { if (step++ === pauses[i] && i + 1 < calls.length) start(i + 1) }
      const db = { get isTransaction() { return open[i].isTransaction }, exec: (sql: string) => { pause(); return open[i].exec(sql) },
        prepare(sql: string) {
          const s = open[i].prepare(sql)
          return {
            setReadBigInts: s.setReadBigInts.bind(s),
            setReturnArrays: s.setReturnArrays.bind(s),
            run(...v: never[]) { pause(); return s.run(...v) },
            get(...v: never[]) { pause(); return s.get(...v) },
          }
        } }
      answers[i] = invoke(i, db)
      if (i + 1 < calls.length && step <= pauses[i]) { left = true; start(i + 1) }
    }
    start(0)
    const won = answers.map(a => (a as { admitted?: boolean }).admitted === true)
    const input = () => ({ calls, pauses, answers })
    same(won.filter(Boolean).length <= 1, true, input)
    same(new Set(answers.flatMap(a => typeof a === 'object' ? [(a as { attempt: string }).attempt] : [])).size <= 1, true, input)
    const admitting = calls.map((c, i) => [c, i] as const).filter(([c]) => !c.reserve)
    // Someone with a grant always wins, and every caller learns the truth about the saved payload.
    same(won.some(Boolean), admitting.some(([c]) => c.granted !== false), input)
    const winner = won.indexOf(true)
    if (winner >= 0) for (const [c, i] of admitting) {
      const retry = invoke(i, open[i], !retryRevoked) as { admitted?: boolean }
      same(typeof retry === 'object' ? retry.admitted : retry, c.payload === calls[winner].payload ? false : 'conflict', input)
    }
    open.forEach(db => db.close())
    return left
  }
  const kinds: Call[] = [{ payload: 1 }, { payload: 2 }, { payload: 1, granted: false }]
  // One admission runs at most 5 statements. A pause beyond the last one means "after it".
  for (const a of kinds) for (const b of kinds) for (const c of kinds)
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) for (const revoked of bools) trial([a, b, c], [i, j, 9], revoked)
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) trial([{ reserve: true }, { reserve: true }, { reserve: true }], [i, j, 9], false)
  rmSync(dir, { recursive: true, force: true })
}

const runs = { review, evidence, claims, 'claims-current': claims, attempts }
assert(Object.hasOwn(runs, which), 'unknown comparison')
const expected = { review: 791_280, evidence: 694_333, claims: 926_080, 'claims-current': 926_080, attempts: 11_556 }
const key = which as keyof typeof runs
await runs[key]()
assert.equal(checked, expected[key], 'incomplete comparison domain')
console.log(which + ': ' + checked + ' comparisons, ' + differences + ' differences')
if (differences) { console.log(first.slice(0, 1200)); process.exitCode = 1 }
