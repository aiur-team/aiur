// node --test components/attention-inbox/examples/publications.test.mts
// Real: Inbox, takeCase, publicationHolds, the planner and the local observer. Simulated: the registry, the saved records, the viewer and their right.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { publicationHolds } from '../../release-automation/examples/publication-holds.mts'
import { observeTarget, type RegistryRead } from '../../release-automation/observe.ts'
import { planArtifacts, type ArtifactTarget } from '../../release-automation/plan.ts'
import { takeCase } from '../src/assignment.ts'
import { inbox, type CaseLink, type CasePage } from '../src/inbox.ts'
import { publicationObject, publicationPage, type KnownPlan, type PublicationHost, type PublicationView } from './publications.mts'

const project = 'game', viewer = 'lead', nowMs = 10
const sha512 = (bytes: string) => createHash('sha512').update(bytes)
const target = (name: string, bytes = name, more: Partial<ArtifactTarget> = {}): ArtifactTarget =>
  ({ registry: 'npm', name, version: '1.2.0', digest: 'sha512:' + sha512(bytes).digest('hex'), ...more })

type Attempt = ReturnType<KnownPlan['previous']>
/** One plan and its newest read. `found` has the bytes that the registry holds for a name, null for none. Without an entry the read times out. */
async function known(targets: ArtifactTarget[], found: Record<string, string | null>, attempt?: Attempt): Promise<KnownPlan> {
  const commit = 'c'.repeat(40)
  const plan = planArtifacts({ commit, channel: 'stable', changed: ['core'],
    artifacts: targets.map((row, i) => ({ ...row, commit, id: 'target ' + i, inputs: ['core'], requires: [] })) })
  assert.ok(plan !== 'invalid')
  const observed = await observeTarget(plan.targets, async (address): Promise<RegistryRead> => {
    const bytes = found[address.name]
    if (bytes === undefined) throw Object.assign(Error('private endpoint'), { code: 'ETIMEDOUT' })
    return bytes === null ? { ...address, kind: 'absent', authoritative: true }
      : { ...address, kind: 'npm', dist: { integrity: 'sha512-' + sha512(bytes).digest('base64') } }
  })
  return { saved: plan, read: 'read 1', batch: { read: 'read 1', plan, observed },
    previous: row => attempt === undefined ? { kind: 'open', digest: row.digest } : attempt }
}

const host = (plans: readonly KnownPlan[], more: Partial<PublicationView> = {}): PublicationHost => ({
  transact: (asked, who, read) => read({ project: asked, viewer: who, plans, allowed: () => true, ...more }),
})
const gap = (source: CaseLink['source'], of = project) => ({ kind: 'source', project: of, source })
const waiting: CasePage = { complete: true, items: [{ project, source: 'requests', object: 'question', revision: 1, open: true, createdMs: 4 }] }
const question = { link: { project, source: 'requests', object: 'question', revision: 1 }, ageMs: 6 }
const row = (...args: Parameters<typeof target>) =>
  ({ link: { project, source: 'publications', object: publicationObject(target(...args)), revision: 1 }, ageMs: null })

/** What the viewer sees beside one open Request, in any order of the rows. */
function look(from: PublicationHost, limit = 200) {
  const seen = inbox({ projects: [project], sources: ['publications', 'requests'], nowMs, limit },
    { publications: asked => publicationPage(asked, viewer, from), requests: () => waiting })
  assert.ok(seen !== 'denied')
  assert.deepEqual(seen.rows[0], question)
  return { rows: seen.rows.slice(1), gaps: seen.gaps }
}
const same = (seen: ReturnType<typeof look>, rows: ReturnType<typeof row>[]) => {
  const sorted = (list: readonly { link: { object: string } }[]) => list.toSorted((a, b) => a.link.object < b.link.object ? -1 : 1)
  assert.deepEqual([sorted(seen.rows), seen.gaps], [sorted(rows), [gap('publications')]])
}

test('an old conflict stays beside a newer plan that is verified', async () => {
  const old = await known([target('game', 'old bytes')], { game: 'new bytes' }), newer = await known([target('game', 'new bytes')], { game: 'new bytes' })
  // Failing control: the newest plan alone is clear. Only the gap says that this is not the whole project.
  same(look(host([newer])), [])
  for (const plans of [[old, newer], [newer, old]]) same(look(host(plans)), [row('game', 'old bytes')])
})

test('a verified sibling takes off only itself, and a target that nobody tried is a row of unknown age', async () => {
  const targets = [target('game'), target('tools')]
  for (const attempt of [undefined, null]) {
    same(look(host([await known(targets, { game: null, tools: null }, attempt)])), [row('game'), row('tools')])
    same(look(host([await known(targets, { game: 'game', tools: null }, attempt)])), [row('tools')])
    same(look(host([await known(targets, { game: 'game' }, attempt)])), [row('tools')])
    same(look(host([await known(targets, { game: 'game', tools: 'tools' }, attempt)])), [])
  }
})

test('one exact target is one row, and any other part of it makes another', async () => {
  const plan = await known([target('game')], { game: null })
  same(look(host([plan, plan, await known([target('game'), target('tools')], { game: 'game', tools: null })])), [row('game'), row('tools')])
  const parts: Partial<ArtifactTarget>[] = [{}, { registry: 'crates.io' }, { name: 'tools' }, { version: '1.2.1' }, { version: '1.2.0+a' }, { version: '1.2.0+b' },
    { platform: 'linux' }, { platform: 'null' }, { platform: 'undefined' }, { digest: target('other').digest }]
  const rows = parts.map(more => row('game', 'game', more))
  assert.equal(new Set(rows.map(({ link }) => link.object)).size, parts.length)
  same(look(host(await Promise.all(parts.map(more => known([target('game', 'game', more)], {}))))), rows)
})

test('records that nobody can read are a gap and hide no other plan or Request', async () => {
  const plan = await known([target('game')], { game: 'game' }), open = await known([target('tools')], { tools: null })
  same(look(host([{ ...plan, saved: null }, open])), [row('tools')])
  // A newer read that did not finish verifies nothing.
  same(look(host([{ ...plan, read: 'read 2' }])), [row('game')])
  same(look(host([{ ...open, previous() { throw Error('private') } }])), [row('tools')])
  // The host selects other plans. That settles nothing, so the gap stays.
  same(look(host([open])), [row('tools')])
  same(look(host([])), [])
  const broken: PublicationHost[] = [host([], { get plans(): never { throw Error('private') } }), host([open], { project: 'other' }),
    host([open], { viewer: 'other' }), { transact: () => 'unavailable' }, { transact() { throw Error('private') } }]
  for (const from of broken) same(look(from), [])
})

test('a viewer without the right learns nothing, also if it ends during the read', async () => {
  const plan = await known([target('game')], { game: null })
  let right = true
  const lost = { ...plan, previous: () => { right = false; return null } }
  // A host that answers with a promise has not said yes.
  const later = host([plan], { allowed: (async () => false) as unknown as () => boolean })
  for (const from of [host([plan], { allowed: () => false }), later, host([lost], { allowed: () => right }), { transact: () => 'forbidden' } as PublicationHost]) {
    right = true
    assert.deepEqual(look(from), { rows: [], gaps: [] })
    right = true
    assert.equal(inbox({ projects: [project], sources: ['publications'], nowMs, limit: 9 }, { publications: asked => publicationPage(asked, viewer, from) }), 'denied')
  }
  // Without the right, the records are not even read. An error there would show as a gap.
  const unread: PublicationHost = { transact: (asked, who, read) =>
    read({ project: asked, viewer: who, allowed: () => false, get plans(): never { throw Error('private') } }) }
  assert.deepEqual(look(unread), { rows: [], gaps: [] })
  // The project or the viewer of the view changes during the read.
  for (const change of [{ project: 'other' }, { viewer: 'other' }]) {
    const from: PublicationHost = { transact(asked, who, read) {
      const view: PublicationView = { project: asked, viewer: who, allowed: () => true, plans: [{ ...plan, previous: () => { Object.assign(view, change); return null } }] }
      return read(view)
    } }
    same(look(from), [])
  }
  // A forbidden project beside a visible one is not named.
  const seen = inbox({ projects: [project, 'secret'], sources: ['publications'], nowMs, limit: 9 },
    { publications: asked => publicationPage(asked, viewer, host([plan], { allowed: () => asked === project })) })
  assert.deepEqual(seen, { rows: [row('game')], gaps: [gap('publications')] })
})

test('201 targets at a limit of 200 show 200 and say that there are more', async () => {
  const targets = Array.from({ length: 201 }, (_, i) => target('part-' + i))
  const from = host([await known(targets, {})]), query = { projects: [project], sources: ['publications' as const], nowMs }
  const ask = (limit: number) => {
    const seen = inbox({ ...query, limit }, { publications: asked => publicationPage(asked, viewer, from) })
    assert.ok(seen !== 'denied')
    return [new Set(seen.rows.map(({ link }) => link.object)).size, seen.gaps]
  }
  assert.deepEqual(ask(200), [200, [gap('publications'), { kind: 'more' }]])
  assert.deepEqual(ask(201), [201, [gap('publications')]])
})

test('a lost Request source leaves the publications, and no source hands on a publication', async () => {
  const from = host([await known([target('game')], { game: null })]), sources = ['publications', 'requests'] as const
  const query = { projects: [project], sources, nowMs, limit: 9 }, publications = (asked: string) => publicationPage(asked, viewer, from)
  const both = [gap('publications'), gap('requests')]
  assert.deepEqual(inbox(query, { publications, requests: () => 'unavailable' }), { rows: [row('game')], gaps: both })
  const forwarded = { complete: true, items: [{ ...row('tools').link, open: true, createdMs: 1, proven: true } as CasePage['items'][number]] }
  assert.deepEqual(inbox(query, { publications, requests: () => forwarded }), { rows: [row('game')], gaps: both })
})

test('a look changes no record, and nobody can take a publication', async () => {
  const plan = await known([target('game'), target('tools')], { game: 'game', tools: null })
  const ledger = [target('game'), target('tools')].map(({ name, digest }) => ({ name, attempt: { kind: 'open' as const, digest } }))
  const kept = { ...plan, previous: (asked: ArtifactTarget) => ledger.find(({ name }) => name === asked.name)!.attempt }
  const records = () => structuredClone([plan.saved, plan.read, plan.batch, ledger]), before = records()
  const seen = look(host([kept]))
  same(seen, [row('tools')])
  assert.deepEqual(records(), before)
  // The owner still has both open uploads and decides the same as before.
  assert.deepEqual(publicationHolds(kept.saved, kept.read, kept.batch, kept.previous).holds.map(({ attempt }) => attempt), [ledger[1].attempt])
  assert.equal(takeCase({ link: row('tools').link as CaseLink, key: 'mine' }, { transact() { throw Error('the store was asked') } }), 'denied')
})
