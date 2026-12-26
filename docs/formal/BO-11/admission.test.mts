import assert from 'node:assert/strict'
import test from 'node:test'
import { admit, parts, rules, type Admission, type Member } from './admission.mts'

const place = { repo: 'r', branch: 'main', base: 'H', policyRev: 'p1' }
const member = (pr: number, head: string): Member => ({ pr, head, author: 'writer', internal: true, draft: false, carried: [],
  review: { ...place, pr, head, approved: true, human: true }, checks: [{ ...place, pr, head, name: 'build', producer: 'ci', result: 'success' }] })
const good: Admission = { ...place, protected: true, required: [{ name: 'build', producer: 'ci' }], writers: ['queue'], enforced: true,
  actor: 'operator', delegates: [], authorMayMerge: false, members: [member(8, 'A'), member(9, 'B')] }
const first = (change: (m: Member) => Partial<Member>) => (x: Admission): Admission =>
  ({ ...x, members: x.members.map((m, i) => i ? m : { ...m, ...change(m) }) })
const review = (change: Partial<Member['review']>) => first(m => ({ review: { ...m.review, ...change } }))
const receipt = (change: Partial<Member['checks'][number]>) => first(m => ({ checks: m.checks.map(c => ({ ...c, ...change })) }))
// Each change is one thing that happened, and says if a landing is still permitted.
const changes: [name: string, harmless: boolean, change: (x: Admission) => Admission][] = [
  ['no queue', true, x => ({ ...x, writers: [] })], ['rules not readable', false, x => ({ ...x, required: null })], ['not protected', false, x => ({ ...x, protected: false })],
  ['protection unknown', false, x => ({ ...x, protected: null })],
  ['writers unknown', false, x => ({ ...x, writers: null })],
  ['two writers', false, x => ({ ...x, writers: ['queue', 'other queue'] })], ['external writer', false, x => ({ ...x, writers: ['external'] })],
  ['queue cannot enforce', false, x => ({ ...x, enforced: false })], ['no members', false, x => ({ ...x, members: [] })],

  ['actor unknown', false, x => ({ ...x, actor: ' ' })], ['author unknown', false, first(() => ({ author: '' }))],
  ['same member twice', false, x => ({ ...x, members: [...x.members, ...x.members.slice(0, 1)] })], ['base moved', false, x => ({ ...x, base: 'H2' })],
  ['new push', false, first(m => ({ head: 'A2', checks: m.checks.map(c => ({ ...c, head: 'A2' })) }))], ['review of another repository', false, review({ repo: 'fork' })],
  ['review for another branch', false, review({ branch: 'next' })], ['review under old rules', false, review({ policyRev: 'p0' })], ['review of another PR', false, review({ pr: 7 })],
  ['not approved', false, review({ approved: false })], ['model approval', false, review({ human: false })], ['draft', false, first(() => ({ draft: true }))],
  ['outside author', false, first(() => ({ internal: false }))],
  ['author submits', false, x => ({ ...x, actor: 'writer' })], ['delegate submits', false, x => ({ ...x, delegates: ['writer'] })], ['unknown parent', false, first(() => ({ carried: null }))],
  ['unselected parent', false, first(() => ({ carried: [5] }))], ['check cancelled', false, receipt({ result: 'cancelled' })], ['check of an old head', false, receipt({ head: 'A0' })],
  ['lookalike check', false, receipt({ producer: 'fork' })], ['check of another name', false, receipt({ name: 'lint' })], ['check of another PR', false, receipt({ pr: 9 })],
  ['check absent', false, first(() => ({ checks: [] }))],
  ['extra red check', true, first(m => ({ checks: [...m.checks, { ...m.checks[0], name: 'lint', result: 'failure' }] }))]]

function admissions(ignore?: Parameters<typeof admit>[1]) {
  let count = 0, previews = 0, wrong = 0
  const judge = (input: Admission, permitted: boolean) => {
    count++
    const result = admit(input, ignore), ok = result.is === 'preview'
    if (ok && result.members.join() !== input.members.map(m => m.pr + ':' + m.head).join()) wrong++
    if (ok) previews++
    if (ok !== permitted) wrong++
  }
  judge(good, true)
  for (const [i, [name, harmless, change]] of changes.entries()) {
    judge(change(good), harmless)
    for (const [name2, harmless2, other] of changes.slice(i + 1)) if (change(good).members.length)
      // Without a queue there is nothing that must enforce. A person merges.
      judge(other(change(good)), harmless && (harmless2 || (name === 'no queue' && name2 === 'queue cannot enforce')))
  }
  return { count, previews, wrong }
}

test('BO-11 allowed: two reviewed members give a preview, for the queue or for a person', () => {
  assert.deepEqual(admit(good), { is: 'preview', path: 'queue', members: ['8:A', '9:B'] })
  assert.deepEqual(admit({ ...good, writers: [] }), { is: 'preview', path: 'protected pull request for a person', members: ['8:A', '9:B'] })
})

test('BO-11 bounded: every set of up to two changes to a right admission', () => {
  assert.deepEqual(admissions(), { count: 538, previews: 5, wrong: 0 })
  for (const part of [...rules, ...parts]) assert.ok(admissions(part).wrong > 0, part)
})

test('BO-11 refused: a new head, and a blank or impossible identity', () => {
  assert.equal(admit(first(() => ({ head: 'B2' }))(good)).is, 'stale')
  for (const change of [{ repo: '' }, { branch: ' ' }, { base: '' }, { policyRev: '' }, { actor: '' }]) assert.deepEqual(admit({ ...good, ...change }), { is: 'blocked', reason: 'identity' })
  for (const change of [{ head: '' }, { author: ' ' }, { pr: 0 }, { pr: 1.5 }, { pr: NaN }]) assert.deepEqual(admit(first(() => change)(good)), { is: 'blocked', reason: 'identity' })
})
