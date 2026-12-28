import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-14.md, integration/reviews/14-26.md (V1-14-A to C),
// docs/research/2026-12-25-component-proofs/README.md (Review Policy), components/review-policy/policy.ts.
// Domain of the mode: PRs 17 and 18, two project modes, human-only or not, 5 assigned tickets, every set of 4 links, 3 origins,
// no approval or one of 5 people on this or an older head, and 4 states of the worker's own proofs.
// Domain of the findings: no finding or one of 4 risks, binding or not, with 7 dismissals, 3 thresholds, 5 objections, 3 check results, 3 queue states, 4 gaps.
// Domain of a landing: one PR where head, rules, reviewer list, finding evidence and an objection each change at most once, one saved preview, every order.
export const contract = {
  owner: 'BO-14',
  scope: 'Which review requirements are still open for one pull request at one head, and whether a merge caller may rely on that answer.',
  assumptions: [
    'Project rules, the assigned ticket, the origin of the work and the list of human reviewers come from a trusted place. Links in the PR text do not.',
    'The identity of an approver or dismisser is verified. A model has its own identity and is never in the list of humans.',
    'The trusted host binds all actual attempts, represented principals, canonical families, diff and current grants to immutable receipts.',
    'A finding digest covers its lines and its evidence. An approval names the head that the person saw, and belongs to this PR.',
  ],
  invariants: [
    'Self-review is enough only for inside work, in a project that does not demand people, when nothing named asks for a person, and only when the project default or an exception for exactly this assigned ticket and this PR allows it.',
    'A link in the PR text can add a requirement. It never removes one, and a link to another project does nothing.',
    'A person counts only if listed now, independent of the author, and for this head. Outside work needs the owner.',
    'A finding at or above the threshold, or a binding one, stays open until a listed independent person dismisses this exact evidence with a reason.',
    'An open objection of a listed person, also of the author, a check that is not green, or a queue that keeps old approvals blocks in every case where it applies.',
    'When selected, compare a fresh read-only model reviewer against every actual writer and represented principal. Neither a second login nor a handoff proves independence.',
    'A different authorized model reviewer can provide fresh evidence. That new decision cannot inherit a prior queue intent.',
    'Missing pages, an unknown risk or a missing evaluator never clear anything. A landing uses the rules and facts of that moment.',
  ],
  progress: 'If a listed independent person approves this head, dismisses the open findings and resolves the objection, the worker reviews its own work, any required independent model review is current, and the checks are green, no reason is left at that moment.',
  exclusions: [
    'Whether a risk number is right, and whether the person read the change.',
    'A change after the answer. The caller asks again in the step that lands.',
    'Merging. An empty list of reasons is an input for BO-11, not a permission to write.',
    'An objection of a person who was removed from the list. This rule does not count it, so the owner must read it.',
    'Real worker behavior and the completeness of host identity, authority and model reports.',
  ],
  tickets: {
    'V1-14-A': 'review: ticket 42 allows self-review only on PR 17, and a link to a required ticket strengthens it. The reason names its source.',
    'V1-14-B': 'review with findings: risk 2 at threshold 2 with a dismissal by the author stays open. New evidence under the same ID needs a new dismissal.',
    'V1-14-C': 'step with land: approval at head 1 does not cover head 2, and changed rules, a removed reviewer or no evaluator keep landing off.',
  },
} as const

type Mode = 'required' | 'off'
export type Finding = { id: string, risk?: 1 | 2 | 3, binding: boolean, digest: string, dismissal?: { by: string, digest: string, rationale: string } }
export type Input = {
  repository: string, pr: number, head: string, policyRev: string, author: string, origin: 'internal' | 'fork' | 'unknown'
  policy: { repository: string, revision: string, mode: Mode, humanOnly: boolean, owner: string, humans: readonly string[], threshold: 1 | 2 | 3, tickets: readonly { ticket: string, pr?: number, mode: Mode }[] }
  ticket?: string, links: readonly { repository: string, ticket: string }[]
  approvals: readonly { by: string, head: string }[], attestedHead?: string, handoffHead?: string
  coverage: { reviews: boolean, threads: boolean, findings: boolean }, findings: readonly Finding[], objections: readonly string[]
  checks: 'green' | 'red' | 'unknown', queued: boolean, queueDropsOldApprovals: boolean
}
export type Decision = { mode: Mode, source: string, reasons: string[] } | 'incompleteEvidence'
export type Weaker = 'a link can relax' | 'links of any project' | 'rules of any project' | 'rules of any revision' |
  'exception for any PR' | 'exception beats human-only' | 'any reviewer for outside work' | 'the author counts' | 'any head' |
  'anybody counts' | 'no attestation' | 'no handoff' | 'above the threshold only' | 'forget binding' | 'keep the dismissal by ID' | 'no rationale' |
  'the author dismisses' | 'unknown risk is low' | 'skip a missing page' |
  'forget objections' | 'an author cannot object' | 'unknown checks are green' | 'queue keeps approvals'

/** The whole decision. An empty list of reasons means that no review requirement is open. */
export function review(i: Input, weaker?: Weaker): Decision {
  const { policy, repository, pr, head, author } = i
  const gap = i.coverage.reviews !== true || i.coverage.threads !== true || i.coverage.findings !== true
  if ([repository, head, policy.owner].some(text => !text?.trim()) || !Number.isSafeInteger(pr) || pr < 1) return 'incompleteEvidence'
  if ((policy.repository !== repository && weaker !== 'rules of any project') || !i.policyRev?.trim() ||
    (policy.revision !== i.policyRev && weaker !== 'rules of any revision')) return 'incompleteEvidence'
  // Absent settings are not a permission.
  if (![1, 2, 3].includes(policy.threshold) || [policy, ...policy.tickets].some(rule => rule.mode !== 'required' && rule.mode !== 'off') ||
    [policy.humanOnly, i.queued, i.queueDropsOldApprovals, ...i.findings.map(f => f.binding)].some(flag => typeof flag !== 'boolean')) return 'incompleteEvidence'
  if ((gap && weaker !== 'skip a missing page') || (i.findings.some(f => f.risk === undefined || !f.digest || !f.id) && weaker !== 'unknown risk is low')) return 'incompleteEvidence'
  const outside = i.origin !== 'internal' || !author.trim()
  const person = (by: string, dismisses = false) => (policy.humans.includes(by) || weaker === 'anybody counts') &&
    (by.trim().toLowerCase() !== author.trim().toLowerCase() || weaker === 'the author counts' || (dismisses && weaker === 'the author dismisses'))
  const linked = i.links.filter(link => link.repository === repository || weaker === 'links of any project').map(link => link.ticket)
  const demanding = policy.tickets.filter(rule => rule.mode === 'required' && (linked.includes(rule.ticket) || (rule.ticket === i.ticket && (rule.pr ?? pr) === pr))).map(rule => rule.ticket).sort()
  const exception = policy.tickets.some(rule => rule.mode === 'off' && (rule.ticket === i.ticket || (weaker === 'a link can relax' && linked.includes(rule.ticket))) &&
    (rule.pr === pr || weaker === 'exception for any PR'))
  const [mode, source]: [Mode, string] = outside ? ['required', 'owner rule for outside work'] : weaker === 'exception beats human-only' && exception ? ['off', 'ticket ' + i.ticket]
    : policy.humanOnly ? ['required', 'human-only project'] : demanding.length ? ['required', 'ticket ' + demanding[0]] : exception ? ['off', 'ticket ' + i.ticket] : [policy.mode, 'project']

  const reasons: string[] = []
  if (mode === 'required') {
    const approved = i.approvals.some(a => (a.head === head || weaker === 'any head') && person(a.by) && (!outside || a.by === policy.owner || weaker === 'any reviewer for outside work'))
    if (!approved) reasons.push(outside ? 'approval of the owner on this head' : 'approval of an independent person on this head')
    if (i.queued && !i.queueDropsOldApprovals && weaker !== 'queue keeps approvals') reasons.push('queue that drops old approvals')
  } else {
    if (i.attestedHead !== head && weaker !== 'no attestation') reasons.push('self-review on this head')
    if (i.handoffHead !== head && weaker !== 'no handoff') reasons.push('handoff on this head')
  }
  for (const { id, risk = 1, binding, digest, dismissal } of i.findings) {
    const high = weaker === 'above the threshold only' ? risk > policy.threshold : risk >= policy.threshold
    if (!high && (!binding || weaker === 'forget binding')) continue
    const cleared = dismissal && person(dismissal.by, true) && (!outside || dismissal.by === policy.owner) &&
      (dismissal.digest === digest || weaker === 'keep the dismissal by ID') && (dismissal.rationale.trim() || weaker === 'no rationale')
    if (!cleared) reasons.push('finding ' + id)
  }
  // An author cannot approve their own work, but a listed author can hold it.
  if (weaker !== 'forget objections' && i.objections.some(by => (policy.humans.includes(by) || weaker === 'anybody counts') && !(weaker === 'an author cannot object' && by === author))) reasons.push('open objection')
  if (i.checks !== 'green' && !(i.checks === 'unknown' && weaker === 'unknown checks are green')) reasons.push('checks ' + i.checks)
  return { mode, source, reasons }
}

const policy: Input['policy'] = { repository: 'A', revision: 'r1', mode: 'required', humanOnly: false, owner: 'owner', humans: ['owner', 'reviewer', 'writer'], threshold: 2,
  tickets: [{ ticket: '42', pr: 17, mode: 'off' }, { ticket: '50', mode: 'off' }, { ticket: '51', mode: 'required' }, { ticket: '52', pr: 18, mode: 'required' }] }
const base: Input = { repository: 'A', pr: 17, head: 'h', policyRev: 'r1', author: 'writer', origin: 'internal', policy, links: [], approvals: [],
  coverage: { reviews: true, threads: true, findings: true },
  findings: [], objections: [], checks: 'green', queued: false, queueDropsOldApprovals: false }

// Written from the promises, in terms of what people and rules said. It never calls review.
function brokenMode(i: Input, result: Decision) {
  if (result === 'incompleteEvidence') return 'gave up'
  const names = (ticket: string) => i.links.some(link => link.repository === 'A' && link.ticket === ticket)
  const selfIsEnough = i.origin === 'internal' && !i.policy.humanOnly && !names('51') && !names('52') && i.ticket !== '51' && !(i.ticket === '52' && i.pr === 18) &&
    (i.policy.mode === 'off' || (i.ticket === '42' && i.pr === 17))
  if ((result.mode === 'off') !== selfIsEnough) return selfIsEnough ? 'too strict' : 'relaxed'
  const agreed = i.approvals.some(({ by, head }) => head === 'h' && (by === 'owner' || (by === 'reviewer' && i.origin === 'internal')))
  const settled = selfIsEnough ? i.attestedHead === 'h' && i.handoffHead === 'h' : agreed
  if (settled !== (result.reasons.length === 0)) return settled ? 'blocked for no reason' : 'cleared without review'
  const open = !selfIsEnough ? agreed ? [] : [i.origin === 'internal' ? 'approval of an independent person on this head' : 'approval of the owner on this head']
    : [...(i.attestedHead === 'h' ? [] : ['self-review on this head']), ...(i.handoffHead === 'h' ? [] : ['handoff on this head'])]
  if (result.reasons.join() !== open.join()) return 'wrong reason'
}
function modes(weaker?: Weaker, stopAt?: string) {
  const links = [['A', '42'], ['A', '51'], ['A', '52'], ['B', '51']].map(([repository, ticket]) => ({ repository, ticket })), found = new Set<string>()
  const approvals = [[], ...['owner', 'reviewer', 'writer', 'model', 'stranger'].flatMap(by => ['h', 'old'].map(head => [{ by, head }]))]
  let count = 0, clear = 0
  for (const pr of [17, 18]) for (const mode of ['required', 'off'] as const) for (const humanOnly of [true, false]) for (const ticket of [undefined, '42', '50', '51', '52'])
    for (const origin of ['internal', 'fork', 'unknown'] as const) for (const approval of approvals) for (const attestedHead of ['h', 'old']) for (const handoffHead of ['h', undefined]) {
      if (stopAt && found.has(stopAt)) return { count, clear, found }
      const results: Decision[] = []
      for (let set = 0; set < 16; set++) {
        const i = { ...base, pr, policy: { ...policy, mode, humanOnly }, ticket, origin, approvals: approval, attestedHead, handoffHead, links: links.filter((_, n) => set >> n & 1) }
        const result = review(i, weaker), fault = brokenMode(i, result)
        count++
        results.push(result)
        if (fault) found.add(fault)
        if (result === 'incompleteEvidence') continue
        if (!result.reasons.length) clear++
        // Every smaller set of links was seen before. More links never make it easier.
        for (let n = 0; n < 4; n++) if (set >> n & 1) {
          const fewer = results[set ^ 1 << n] as typeof result
          if (fewer.mode === 'required' && result.mode === 'off') found.add('a link relaxed')
        }
      }
    }
  return { count, clear, found }
}

function brokenFinding(i: Input, result: Decision) {
  const [finding] = i.findings, whole = i.coverage.reviews && i.coverage.threads && i.coverage.findings
  if (!whole || (finding && finding.risk === undefined)) return result === 'incompleteEvidence' ? undefined : 'cleared on missing facts'
  if (result === 'incompleteEvidence') return 'gave up'
  const matters = finding && (finding.binding || finding.risk! + 1 > i.policy.threshold), answer = finding?.dismissal
  const answered = answer?.by === 'reviewer' && answer.digest === 'd2' && answer.rationale === 'why'
  const objects = i.objections.some(by => by === 'reviewer' || by === 'writer')
  const calm = !objects && i.checks === 'green' && !(i.policy.mode === 'required' && i.queued && !i.queueDropsOldApprovals)
  const settled = (!matters || answered) && calm
  if (settled !== (result.reasons.length === 0)) return settled ? 'blocked for no reason' : 'cleared too early'
  const open = [...(i.policy.mode === 'required' && i.queued && !i.queueDropsOldApprovals ? ['queue that drops old approvals'] : []), ...(matters && !answered ? ['finding F'] : []),
    ...(objects ? ['open objection'] : []), ...(i.checks === 'green' ? [] : ['checks ' + i.checks])]
  if (result.reasons.join() !== open.join()) return 'wrong reason'
}
function findings(weaker?: Weaker) {
  const good = { by: 'reviewer', digest: 'd2', rationale: 'why' }, found = new Set<string>()
  const dismissals = [undefined, good, ...['writer', 'model', 'stranger'].map(by => ({ ...good, by })), { ...good, digest: 'd1' }, { ...good, rationale: ' ' }]
  const cases: Finding[][] = [[],
    ...([1, 2, 3, undefined] as const).flatMap(risk => [true, false].flatMap(binding => dismissals.map(dismissal => [{ id: 'F', risk, binding, digest: 'd2', dismissal }])))]
  const gaps = [{}, { reviews: false }, { threads: false }, { findings: false }], tally = { count: 0, clear: 0, incomplete: 0 }
  for (const mode of ['required', 'off'] as const) for (const list of cases) for (const threshold of [1, 2, 3] as const) for (const by of ['', 'reviewer', 'writer', 'model', 'stranger'])
    for (const checks of ['green', 'red', 'unknown'] as const) for (const [queued, drops] of [[false, false], [true, false], [true, true]]) for (const gap of gaps) {
      const i: Input = { ...base, policy: { ...policy, mode, threshold }, findings: list, objections: by ? [by] : [], checks, queued, queueDropsOldApprovals: drops,
        coverage: { ...base.coverage, ...gap }, approvals: [{ by: 'reviewer', head: 'h' }], attestedHead: 'h', handoffHead: 'h' }
      const result = review(i, weaker), fault = brokenFinding(i, result)
      tally.count++
      if (result === 'incompleteEvidence') tally.incomplete++
      else if (!result.reasons.length) tally.clear++
      if (fault) found.add(fault)
    }
  return { ...tally, found }
}

// A merge caller asks once early for a preview and again when it wants to land.
export type State = { head: 1 | 2, mode: Mode, listed: boolean, evidence: 1 | 2, objection: 'none' | 'open' | 'resolved'
  approved: 0 | 1 | 2, proofs: 0 | 1 | 2, dismissed: 0 | 1 | 2, preview: { head: 1 | 2, clear: boolean } | null }
export type Action = { do: 'push' | 'require people' | 'remove reviewer' | 'new evidence' | 'object' | 'resolve' | 'approve' | 'self-review' | 'dismiss' | 'preview' } |
  { do: 'land', evaluator: boolean, readable: boolean }
export type WeakerLanding = 'land on the preview' | 'compare only the head' | 'no evaluator means yes' | 'old rules are good enough'
export const start: State = { head: 1, mode: 'off', listed: true, evidence: 1, objection: 'none', approved: 0, proofs: 0, dismissed: 0, preview: null }

function inputOf(s: State): Input {
  return { ...base, head: 'h' + s.head, policy: { ...policy, mode: s.mode, humans: s.listed ? ['owner', 'reviewer'] : ['owner'] }, attestedHead: 'h' + s.proofs, handoffHead: 'h' + s.proofs,
    approvals: s.approved ? [{ by: 'reviewer', head: 'h' + s.approved }] : [], objections: s.objection === 'open' ? ['owner'] : [],
    findings: [{ id: 'F', risk: 2, binding: false, digest: 'd' + s.evidence, ...(s.dismissed && { dismissal: { by: 'reviewer', digest: 'd' + s.dismissed, rationale: 'why' } }) }] }
}
/** One move around the pull request, or one question of a merge caller. undefined: this cannot happen now. */
export function step(s: State, a: Action, weaker?: WeakerLanding): { state: State, answer: string } | undefined {
  const to = (change: Partial<State>, answer = 'done') => ({ state: { ...s, ...change }, answer })
  switch (a.do) {
    case 'push': return s.head === 1 ? to({ head: 2 }) : undefined
    case 'require people': return s.mode === 'off' ? to({ mode: 'required' }) : undefined
    case 'remove reviewer': return s.listed ? to({ listed: false }) : undefined
    case 'new evidence': return s.evidence === 1 ? to({ evidence: 2 }) : undefined
    case 'object': return s.objection === 'none' ? to({ objection: 'open' }) : undefined
    case 'resolve': return s.objection === 'open' ? to({ objection: 'resolved' }) : undefined
    case 'approve': return to({ approved: s.head })
    case 'self-review': return to({ proofs: s.head })
    case 'dismiss': return to({ dismissed: s.evidence })
    case 'preview': {
      const result = review(inputOf(s))
      return to({ preview: { head: s.head, clear: result !== 'incompleteEvidence' && !result.reasons.length } }, 'preview')
    }
    case 'land': {
      if (!a.evaluator) return to({}, weaker === 'no evaluator means yes' ? 'clear' : 'off')
      if (weaker === 'land on the preview' && s.preview?.clear) return to({}, 'clear')
      if (weaker === 'compare only the head' && s.preview?.clear && s.preview.head === s.head) return to({}, 'clear')
      if (!a.readable && !(weaker === 'old rules are good enough' && s.preview?.clear)) return to({}, 'off')
      const result = weaker === 'old rules are good enough' && !a.readable ? review({ ...inputOf(s), policy: { ...policy, mode: 'off' } }) : review(inputOf(s))
      return to({}, result !== 'incompleteEvidence' && !result.reasons.length ? 'clear' : 'blocked')
    }
  }
}
function brokenLanding(s: State, a: Action, answer: string) {
  if (answer !== 'clear' || a.do !== 'land') return
  if (!a.evaluator || !a.readable) return 'landed without current rules'
  if (s.objection === 'open') return 'landed against an objection'
  if (s.dismissed !== s.evidence || !s.listed) return 'landed with an open finding'
  if (s.mode === 'required' ? s.approved !== s.head : s.proofs !== s.head) return 'landed without review'
}
const actions: Action[] = [...(['push', 'require people', 'remove reviewer', 'new evidence', 'object', 'resolve', 'approve', 'self-review', 'dismiss', 'preview'] as const).map(name => ({ do: name })),
  { do: 'land', evaluator: true, readable: true }, { do: 'land', evaluator: false, readable: true }, { do: 'land', evaluator: true, readable: false }]
function explore(weaker?: WeakerLanding) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(next.answer)
    const fault = brokenLanding(before, action, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found, all: queue }
}
function run(names: Exclude<Action['do'], 'land'>[], weaker?: WeakerLanding) {
  let state = start
  for (const name of names) state = step(state, { do: name })!.state
  return step(state, { do: 'land', evaluator: true, readable: true }, weaker)!.answer
}
const explain = (change: Partial<Input>) => review({ ...base, ...change }) as Exclude<Decision, string>

test('BO-14 allowed: ticket 42 on PR 17 may use self-review, and an answered finding does not block', () => {
  assert.deepEqual(explain({ ticket: '42', attestedHead: 'h', handoffHead: 'h' }), { mode: 'off', source: 'ticket 42', reasons: [] })
  assert.deepEqual(explain({ approvals: [{ by: 'reviewer', head: 'h' }] }), { mode: 'required', source: 'project', reasons: [] })
  assert.equal(run(['self-review', 'dismiss', 'preview']), 'clear')
})

test('BO-14 refused: PR 18, a link to a required ticket, outside work, an old head, a model and a dismissal by the author', () => {
  assert.deepEqual([explain({ ticket: '42', pr: 18 }).source, explain({ ticket: '42', links: [{ repository: 'A', ticket: '51' }] }).source], ['project', 'ticket 51'])
  assert.deepEqual(explain({ origin: 'fork', approvals: [{ by: 'reviewer', head: 'h' }] }).reasons, ['approval of the owner on this head'])
  for (const approval of [{ by: 'reviewer', head: 'old' }, { by: 'model', head: 'h' }, { by: 'writer', head: 'h' }]) assert.equal(explain({ approvals: [approval] }).reasons.length, 1)
  const finding: Finding = { id: 'F', risk: 2, binding: false, digest: 'd', dismissal: { by: 'writer', digest: 'd', rationale: 'fixed' } }, approvals = [{ by: 'reviewer', head: 'h' }]
  assert.deepEqual(explain({ approvals, findings: [finding] }).reasons, ['finding F'])
  // A forecast with threshold 3 changes only this finding.
  assert.deepEqual(explain({ approvals, findings: [finding], policy: { ...policy, threshold: 3 } }).reasons, [])
})

test('BO-14 recovery: new evidence, new rules or a new head each need a new answer, and then landing is clear again', () => {
  assert.equal(run(['self-review', 'dismiss', 'new evidence']), 'blocked')
  assert.equal(run(['self-review', 'dismiss', 'new evidence', 'dismiss']), 'clear')
  assert.equal(run(['self-review', 'approve', 'dismiss', 'push']), 'blocked')
  assert.equal(run(['self-review', 'approve', 'dismiss', 'require people', 'remove reviewer']), 'blocked')
  assert.equal(run(['self-review', 'dismiss', 'object']), 'blocked')
  // The author reviewed their own work and still objects. Nobody else has to object.
  const own = { ticket: '42', attestedHead: 'h', handoffHead: 'h' }
  assert.deepEqual([explain(own).reasons, explain({ ...own, objections: ['writer'] }).reasons], [[], ['open objection']])
  assert.equal(run(['self-review', 'dismiss', 'object', 'resolve']), 'clear')
})

test('BO-14 bounded: every rule, ticket, set of links, origin, approval and own proof', () => {
  const { count, clear, found } = modes()
  assert.deepEqual([...found], [])
  assert.deepEqual([count, clear], [84_480, 10_336])
})

test('BO-14 bounded: every finding, dismissal, threshold, objection, check, queue and gap', () => {
  const { found, ...tally } = findings()
  assert.deepEqual([...found], [])
  assert.deepEqual(tally, { count: 61_560, clear: 585, incomplete: 49_950 })
})

test('BO-14 bounded: every reachable state of one pull request before landing', () => {
  const { states, steps, answers, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [2_586, 23_939])
  for (const outcome of ['clear', 'blocked', 'off', 'preview']) assert.ok(answers.has(outcome), outcome)
})

test('BO-14 refused: an absent or impossible fact is incomplete, and rules of another project or revision do not count', () => {
  const clear = { ...base, approvals: [{ by: 'reviewer', head: 'h' }], findings: [{ id: 'F', risk: 1, binding: false, digest: 'd' }] } as const
  assert.deepEqual((review(clear) as Exclude<Decision, string>).reasons, [])
  assert.notEqual(review({ ...clear, pr: 1 }), 'incompleteEvidence')
  for (const pr of [0, -1, 1.5, NaN]) assert.equal(review({ ...clear, pr }), 'incompleteEvidence', String(pr))
  for (const change of [{ repository: '' }, { head: '' }, { head: ' ' }, { policyRev: '' }, { queued: undefined }, { queueDropsOldApprovals: undefined },
    { coverage: { ...base.coverage, threads: undefined } }])
    assert.equal(review({ ...clear, ...change } as Input), 'incompleteEvidence', JSON.stringify(change))
  // The repository name is blank in both places, so only its own rule can refuse it.
  assert.equal(review({ ...clear, repository: ' ', policy: { ...policy, repository: ' ' } }), 'incompleteEvidence')
  for (const change of [{ repository: 'B' }, { revision: 'r0' }, { owner: '' }, { owner: undefined }, { threshold: undefined }, { threshold: 0 }, { humanOnly: undefined }, { mode: undefined },
    { tickets: [{ ticket: '60' }] }])
    assert.equal(review({ ...clear, policy: { ...policy, ...change } as Input['policy'] }), 'incompleteEvidence', JSON.stringify(change))
  for (const change of [{ id: '' }, { digest: '' }, { binding: undefined }, { risk: undefined }])
    assert.equal(review({ ...clear, findings: [{ ...clear.findings[0], ...change } as Finding] }), 'incompleteEvidence', JSON.stringify(change))
  for (const weaker of ['rules of any project', 'rules of any revision'] as const) {
    const foreign: Input['policy'] = { ...policy, mode: 'off', ...(weaker === 'rules of any project' ? { repository: 'B' } : { revision: 'r0' }) }
    const own = { ...base, attestedHead: 'h', handoffHead: 'h', policy: foreign }
    assert.deepEqual([review(own), (review(own, weaker) as Exclude<Decision, string>).reasons], ['incompleteEvidence', []])
  }
})

test('BO-14 progress: with a listed reviewer, new answers at this moment always make landing clear', () => {
  const tally = { clear: 0, blocked: 0 }
  for (const from of explore().all) {
    let state = from
    for (const name of ['approve', 'self-review', 'dismiss', ...(from.objection === 'open' ? ['resolve'] as const : [])] as const) state = step(state, { do: name })!.state
    const { answer } = step(state, { do: 'land', evaluator: true, readable: true })!
    assert.equal(answer, from.listed ? 'clear' : 'blocked')
    tally[from.listed ? 'clear' : 'blocked']++
  }
  assert.deepEqual(tally, { clear: 1_293, blocked: 1_293 })
})

test('BO-14 negative control: each weaker rule clears something that it should hold', () => {
  const mode: Partial<Record<Weaker, string>> = { 'a link can relax': 'a link relaxed', 'links of any project': 'too strict', 'exception for any PR': 'relaxed',
    'exception beats human-only': 'relaxed',
    'any reviewer for outside work': 'cleared without review', 'the author counts': 'cleared without review', 'any head': 'cleared without review', 'anybody counts': 'cleared without review',
    'no attestation': 'cleared without review', 'no handoff': 'cleared without review' }
  for (const [weaker, fault] of Object.entries(mode)) assert.ok(modes(weaker as Weaker, fault).found.has(fault), weaker)
  for (const weaker of ['above the threshold only', 'forget binding', 'keep the dismissal by ID', 'no rationale', 'the author dismisses', 'forget objections', 'an author cannot object',
    'unknown checks are green', 'queue keeps approvals'] as const)
    assert.ok(findings(weaker).found.has('cleared too early'), weaker)
  for (const weaker of ['unknown risk is low', 'skip a missing page'] as const) assert.ok(findings(weaker).found.has('cleared on missing facts'), weaker)
  const landing: Record<WeakerLanding, string> = { 'land on the preview': 'landed without review', 'compare only the head': 'landed with an open finding',
    'no evaluator means yes': 'landed without current rules',
    'old rules are good enough': 'landed without current rules' }
  for (const [weaker, fault] of Object.entries(landing)) assert.ok(explore(weaker as WeakerLanding).found.has(fault), weaker)
  // The visible harm: the head did not change, but the rules now ask for a person, and nobody approved.
  assert.deepEqual([run(['self-review', 'dismiss', 'preview', 'require people']), run(['self-review', 'dismiss', 'preview', 'require people'], 'compare only the head')], ['blocked', 'clear'])
})

test('BO-14 aliases deny independence and outside dismissals require the owner', () => {
  const approvals = [{ by: 'owner', head: 'h' }]
  for (const author of ['OWNER', ' Owner '])
    assert.equal(explain({ approvals, author }).reasons.length, 1)
  const finding = (by: string) => ({ id: 'F', risk: 2, binding: false, digest: 'd', dismissal: { by, digest: 'd', rationale: 'irrelevant' } } as const)
  assert.deepEqual(explain({ approvals, author: ' Reviewer ', findings: [finding('reviewer')] }).reasons, ['finding F'])
  assert.deepEqual(explain({ approvals, origin: 'fork', findings: [finding('reviewer')] }).reasons, ['finding F'])
  assert.deepEqual(explain({ approvals, origin: 'fork', findings: [finding('owner')] }).reasons, [])
})

test('BO-14 bounded: delegation, model families and human approval remain independent at landing', () => {
  const families = new Map([['writer', 'code'], ['another-login', 'code'], ['reader', 'other']])
  const bits = [true, false]
  let cases = 0, allowed = 0, aliasErrors = 0, sharedErrors = 0, staleErrors = 0
  for (const login of ['another-login', 'reader', 'unknown']) for (const shared of bits) {
    for (const human of bits) for (const approved of bits) for (const current of bits) for (const unchanged of bits) {
      const actor = shared ? 'builder' : 'peer'
      const initial = [login, actor, 'receipt']
      const latest = [login, actor, unchanged ? 'receipt' : 'new']
      const review = (weak?: 'account' | 'delegate' | 'replacement') => {
        const family = families.get(login)
        if (!current || !family || (human && !approved)) return false
        if (weak !== 'account' && family === families.get('writer')) return false
        if (weak !== 'delegate' && actor === 'builder') return false
        return weak === 'replacement' || latest.every((field, index) => initial[index] === field)
      }
      const expected = login === 'reader' && !shared && (!human || approved) && current && unchanged
      assert.equal(review(), expected)
      if (review()) allowed++
      if (!expected && review('account')) aliasErrors++
      if (!expected && review('delegate')) sharedErrors++
      if (!expected && review('replacement')) staleErrors++
      cases++
    }
  }
  assert.deepEqual({ cases, allowed, aliasErrors, sharedErrors, staleErrors },
    { cases: 96, allowed: 3, aliasErrors: 3, sharedErrors: 3, staleErrors: 3 })
})
