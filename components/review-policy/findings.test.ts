import assert from 'node:assert/strict'
import test from 'node:test'
import { reviewFindings, reviewForLanding, type Finding, type FindingsInput, type Risk } from './findings.ts'

// Simulated trusted policy, identities and review pages for a single revision.
const policy = { repository: 'A', revision: 'r1', mode: 'required', humanOnly: false, owner: 'owner',
  humans: ['reviewer', 'owner', 'writer', 'Writer', ' '], tickets: [{ ticket: '42', pr: 17, mode: 'off' }], threshold: 2 } as const
const good = { by: 'reviewer', id: 'F', head: 'h', digest: 'd', rationale: 'The input is a constant.' }
const finding = (change: Partial<Finding> = {}): Finding => ({ id: 'F', head: 'h', risk: 2, binding: false, digest: 'd', ...change })
const input: FindingsInput = { repository: 'A', policyRev: 'r1', pr: 17, head: 'h', policy, linked: [], author: 'writer', provenance: 'internal',
  coverage: { reviews: true, threads: true, findings: true }, approvals: [{ by: 'reviewer', head: 'h' }], findings: [] }
function explain(change: Partial<FindingsInput> = {}, simulate?: Risk) {
  const view = reviewFindings({ ...input, ...change }, simulate)
  assert.equal(view.kind, 'resolved')
  return view
}
const open = (findings: Finding[], change: Partial<FindingsInput> = {}) => explain({ ...change, findings }).blocking.map(({ id }) => id)

test('risk 2 at threshold 2 with an author dismissal stays blocked, and threshold 3 changes only the forecast', () => {
  const findings = [finding({ dismissal: { ...good, by: 'writer' } })], live = explain({ findings })
  assert.deepEqual(live, { kind: 'resolved', repository: 'A', pr: 17, head: 'h', policyRev: 'r1', mode: 'required', source: 'A repository', requiresHuman: true, approvedBy: 'reviewer', threshold: 2,
    blocking: [{ id: 'F', risk: 2, binding: false }], reasons: ['Finding "F" with risk 2 needs a documented dismissal by an authorized independent human'] })
  const { forecast, ...same } = explain({ findings }, 3)
  assert.deepEqual(same, live)
  assert.deepEqual(forecast, { threshold: 3, blocking: [], requiresHuman: true, reasons: [] })
  // A stricter trial shows what it would add, and the live answer stays clear.
  const strict = explain({ findings: [finding({ risk: 1 })] }, 1)
  assert.deepEqual([strict.reasons, strict.forecast?.blocking.length], [[], 1])
})

test('each threshold holds the findings at or above it, and a binding finding at any risk', () => {
  const held = ([1, 2, 3] as const).map(threshold => ([1, 2, 3] as const).filter(risk =>
    open([finding({ risk })], { policy: { ...policy, threshold } }).length))
  assert.deepEqual(held, [[1, 2, 3], [2, 3], [3]])
  assert.deepEqual(open([finding({ risk: 1, binding: true })], { policy: { ...policy, threshold: 3 } }), ['F'])
  assert.deepEqual(open([finding({ risk: 1, binding: true, dismissal: { ...good, by: 'writer' } })]), ['F'])
  assert.deepEqual(open([finding({ risk: 1, binding: true, dismissal: good })]), [])
})

test('a repeated suggestion needs nothing, and a dismissal clears only its own finding', () => {
  const suggestion = finding({ id: 'simplify', risk: 1 })
  assert.deepEqual(explain({ findings: [suggestion, suggestion] }), explain())
  const first = finding({ id: 'F1', risk: 3, dismissal: { ...good, id: 'F1' } }), second = finding({ id: 'F2' })
  assert.deepEqual(open([first, second, suggestion]), ['F2'])
  assert.deepEqual(open([{ ...first, dismissal: undefined }, second]), ['F1', 'F2'])
  // Equal evidence under another name was not dismissed.
  const copied = finding({ id: 'F2', dismissal: { ...good, id: 'F1' } })
  assert.deepEqual([open([copied]), open([{ ...copied, dismissal: { ...good, id: 'F2' } }])], [['F2'], []])
  // The same name with other evidence is a second finding.
  assert.deepEqual(open([finding({ dismissal: good }), finding({ digest: 'other' })]), ['F'])
  // After a verified correction the host leaves F2 out.
  assert.deepEqual(open([first, suggestion]), [])
})

test('new evidence or a new head needs a new dismissal, and an unchanged one still holds', () => {
  const answered = finding({ dismissal: good })
  assert.deepEqual([open([answered]), open([answered])], [[], []])
  assert.deepEqual(open([{ ...answered, digest: 'new' }]), ['F'])
  assert.deepEqual(open([{ ...answered, digest: 'new', dismissal: { ...good, digest: 'new' } }]), [])
  // The finding, its dismissal or both can come from an older head. Only a new dismissal of the finding at this head counts.
  const approvals = [{ by: 'reviewer', head: 'h2' }]
  assert.deepEqual(open([answered], { head: 'h2', approvals }), ['F'])
  const renewed = { ...good, head: 'h2' }
  assert.deepEqual(open([{ ...answered, head: 'h2' }], { head: 'h2', approvals }), ['F'])
  assert.deepEqual(open([{ ...answered, dismissal: renewed }], { head: 'h2', approvals }), ['F'])
  assert.deepEqual(open([{ ...answered, head: 'h2', dismissal: renewed }], { head: 'h2', approvals }), [])
})

test('only a listed, independent human with a reason can dismiss, under the current list', () => {
  const by = (name: string, change: Partial<FindingsInput> = {}) => open([finding({ dismissal: { ...good, by: name } })], change).length === 0
  assert.deepEqual(['reviewer', 'owner', 'writer', 'Writer', 'model', '', ' '].map(name => by(name)), [true, true, false, false, false, false, false])
  assert.equal(by('reviewer', { policy: { ...policy, humans: ['owner'] } }), false)
  for (const dismissal of [undefined, null, 'dismissed', {}, { by: 'reviewer', id: 'F', head: 'h', digest: 'd' }, { ...good, id: undefined }, { ...good, head: undefined }, { ...good, rationale: ' ' }, { ...good, rationale: true }, { ...good, by: ['reviewer'] }, { ...good, digest: undefined }])
    assert.deepEqual(open([finding({ dismissal: dismissal as never })]), ['F'], JSON.stringify(dismissal))
  // As for an approval, outside work and an unknown author need the owner.
  for (const change of [{ provenance: 'donor' }, { provenance: 'fork' }, { provenance: 'external' }, { provenance: 'unknown' }, { author: '' }, { author: ' ' }, { author: undefined as never }] as const)
    assert.deepEqual([by('reviewer', change), by('owner', change)], [false, true], JSON.stringify(change))
  assert.equal(by('owner', { provenance: 'fork', author: 'owner' }), false)
})

test('a finding also holds self-reviewed work, and answering it leaves the other requirements open', () => {
  const own = { ticket: '42', approvals: [], attestedHead: 'h', handoffHead: 'h' }
  const clear = explain(own), held = explain({ ...own, findings: [finding()] })
  assert.deepEqual([clear.mode, clear.requiresHuman, clear.reasons], ['off', false, []])
  assert.deepEqual([held.mode, held.requiresHuman, held.reasons.length], ['off', true, 1])
  assert.deepEqual(explain({ approvals: [], findings: [finding({ dismissal: good })] }).reasons, ['Independent human approval required on this head'])
  assert.equal(explain({ approvals: [], findings: [finding()] }).reasons.length, 2)
})

test('a missing last page or an unreadable finding is incomplete, and the restored page blocks', () => {
  const pages = [[finding({ id: 'simplify', risk: 1 })], [finding({ id: 'last', risk: 3 })]]
  const read = (count: number) => reviewFindings({ ...input, findings: pages.slice(0, count).flat(), coverage: { ...input.coverage, findings: count === pages.length } })
  assert.deepEqual(read(1), { kind: 'incompleteEvidence' })
  const whole = read(2)
  assert.ok(whole.kind === 'resolved' && whole.blocking[0].id === 'last')

  const incomplete = (change: object, simulate?: unknown) => assert.deepEqual(reviewFindings({ ...input, ...change } as FindingsInput, simulate as Risk), { kind: 'incompleteEvidence' }, JSON.stringify(change))
  for (const change of [{ risk: undefined }, { risk: 0 }, { risk: 4 }, { risk: 1.5 }, { risk: '3' }, { risk: NaN }, { id: '' }, { id: 7 }, { digest: ' ' }, { digest: undefined }, { head: undefined }, { head: '' }, { binding: undefined }, { binding: 'no' }])
    incomplete({ findings: [finding(), { ...finding({ risk: 1 }), ...change }] })
  for (const findings of [undefined, null, 'none', {}, [null], ['F'], new Array(1)]) incomplete({ findings })
  for (const threshold of [undefined, 0, 4, '2', NaN]) incomplete({ policy: { ...policy, threshold } })
  for (const simulate of [0, 4, '3', null]) incomplete({}, simulate)
  incomplete({ policyRev: 'r2' })
})

test('a dismissal needs a different account even if another spelling is trusted', () => {
  const dismiss = (author: string, by: string) => open([finding({ dismissal: { ...good, by } })], { author })
  for (const [author, by] of [['writer', 'Writer'], [' Writer ', 'writer'], ['Writer', 'writer'], ['other', 'Reviewer']])
    assert.deepEqual(dismiss(author, by), ['F'])
  assert.deepEqual(dismiss('other', 'reviewer'), [])
})

const scope = { branch: 'main', base: 'B', queued: true, dropsOldApprovals: true, objections: [] }
function land(change: Partial<FindingsInput> = {}) {
  // The blank name above is for findings. Landing refuses such a list.
  const merged = { ...input, ...change }, view = reviewForLanding({ ...merged, policy: { ...merged.policy, humans: ['reviewer', 'owner'] } }, scope)
  assert.equal(view.kind, 'resolved')
  return view
}

test('two tickets with the same review differ only in the evaluated ticket, at every head', () => {
  const [first, second] = [land({ ticket: '11' }), land({ ticket: '12' })]
  assert.deepEqual([first.evaluated, second.evaluated], [{ repository: 'A', ticket: '11' }, { repository: 'A', ticket: '12' }])
  assert.deepEqual({ ...first, evaluated: null }, { ...second, evaluated: null })
  const next = land({ ticket: '11', head: 'h2', approvals: [{ by: 'reviewer', head: 'h2' }] })
  assert.deepEqual([next.evaluated, next.receipt.head], [first.evaluated, 'h2'])
  // The same number elsewhere is another ticket.
  assert.deepEqual(land({ ticket: '11', repository: 'B', policy: { ...policy, repository: 'B' } }).evaluated, { repository: 'B', ticket: '11' })
})

test('without an assignment the evaluated ticket is unknown, whatever the pull request links', () => {
  const linked = [{ repository: 'A', ticket: '11' }]
  for (const change of [{}, { ticket: undefined }, { ticket: '' }, { ticket: ' ' }, { linked }, { linked, ticket: ' ' }])
    assert.deepEqual(land(change).evaluated, { repository: 'A', ticket: null }, JSON.stringify(change))
  // A linked ticket can add review, and it still is no assignment.
  const required = land({ linked, policy: { ...policy, mode: 'off', tickets: [{ ticket: '11', mode: 'required' }] } })
  assert.deepEqual([required.evaluated.ticket, required.receipt.decision.source], [null, 'A ticket #11'])
  assert.equal(land({ linked, ticket: '12' }).evaluated.ticket, '12')
})

test('the evaluated ticket changes no reason, receipt or mode, and incomplete evidence names none', () => {
  const decision = { source: 'A repository', author: 'writer', provenance: 'internal', queued: true, mode: 'required', reviewer: 'reviewer' }
  const receipt = { repo: 'A', branch: 'main', base: 'B', pr: 17, head: 'h', policyRev: 'r1', approved: true, independentHuman: true, decision }
  assert.deepEqual(land({ ticket: '11' }), { kind: 'resolved', reasons: [], receipt, evaluated: { repository: 'A', ticket: '11' } })
  const blocked = land({ ticket: '11', findings: [finding()] })
  assert.deepEqual([blocked.evaluated.ticket, blocked.receipt], ['11', { ...receipt, approved: false }])
  // Ticket 42 has an exception on this pull request. The fact names the ticket that was really used.
  const exception = land({ ticket: '42', approvals: [], attestedHead: 'h', handoffHead: 'h' })
  assert.deepEqual([exception.evaluated.ticket, exception.receipt.decision.mode, exception.reasons], ['42', 'off', []])
  // The policy compares the exact text, so the fact is not tidied up either.
  const padded = land({ ticket: ' 42 ' })
  assert.deepEqual([padded.evaluated.ticket, padded.receipt.decision.mode], [' 42 ', 'required'])
  assert.deepEqual(reviewForLanding({ ...input, ticket: '11' }, scope), { kind: 'incompleteEvidence' })
})
