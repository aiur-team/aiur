import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-08.md, integration/methods.json (V1-08-A), integration/reviews/01-13.md,
// integration/INTAKE.md, components/group-intake/SKILL.md, src/intake-policy.ts, src/submit.ts, references/consolidation.md and history/operator.md (OPS-12).
// Domain of the review: two needs, two tickets with four levels of coverage for each need, similar words or not, fifteen changes since the review or none,
// with and without a reason, recommend or create, and a third ticket in this or another project when nothing changed.
// Domain of the submission: hosts h1 and h2 with one work key, the same title in a second project, two requests under way, a lost host, an ended grant for each project, a new owner, every order.
// Domain of the transfer: one decision, one link in each direction, two writes under way for each, a changed ticket, an ended grant, every order. Links: all 4096 graphs of four tickets.
// Domain of the repeat: one step with two proofs, the second from a repair or only saved late, two reports of the same fault, one reminder and one unclear report, the check of Tickets on the proven place, a held or ordered rank, an ended grant, a lost reply, every order.
// Connected pickup (#10345): two events and a reservation at any of three positions.
export const contract = {
  owner: 'BO-08',
  scope: 'What to propose for requested work, one ticket for one work key, and moving everything from a duplicate before it closes. One new opening for a repeat of a fault that had passed its check.',
  assumptions: [
    'For connected pickup, the host binds the actor and reads the complete outcome, tracker link and current grant under the claim lock.',
    'A reviewer decided which needs each ticket covers, and named other outcomes that must stay. This file does not judge meaning.',
    'A tracker with keyed creation keeps one ticket for a project and work key, and checks grant, revision and claim in the step of the edit.',
    'For a separate body write all hosts resolve the durable reservation. The destination retains the approved text independently from the current ticket body.',
    'The tracker keeps an item written twice under one row key once. The merged checklist does not require this yet.',
    'For a repeat, someone decided that both reports show the same fault. Tickets and Build Queue save its key in the step of the decision, and Tickets refuses a proof that was observed before the latest failure it knows.',
    'The message sink keeps one message for one key. An expired grant is an ended grant. A grant is for one project.',
    'A pause, a hold or any other edit of a ticket by a person changes its revision. Source and survivor of a transfer are in one project.',
  ],
  invariants: [
    'The confirmed step must still have the same released outcome, live ticket and authority at reservation. An unrelated step may proceed.',
    'Similar words or a shared file never combine work. Only a covered need makes a match, and two tickets are a duplicate only if they are in one project and cover exactly the same needs. Only these are named for consolidation.',
    'A match in any searched project counts. If each need is verified somewhere, the answer cites those tickets. If each need is at least promised, it is reused and nothing is written twice.',
    'A proposal writes in one project. A match in another project, or a partial match beside a duplicate, is named as related and stays as it is.',
    'A need that nobody covers is added to the matching ticket of this project, or becomes a new ticket here with only that need. A new ticket for a covered need asks for a reason.',
    'Partial search, an absent field, a ticket outside the searched scope, unknown owner or unknown coverage gives incomplete. It never means that no work exists.',
    'A changed scope, project, action, reason, proposal, actor, ticket, revision or owner generation gives stale, also when the first owner came back.',
    'One project and work key get at most one ticket, whatever happens to a reply or a host. The same title elsewhere is other work.',
    'A submission needs a full look at exactly its own project since the last reply and since the host was lost. A look at another project does not count.',
    'Every look, read and edit needs a current grant for that project. An edit lands only on the reviewed revision and owner generation. Its owner gets one message.',
    'A non-atomic create stays unresolved until the same target has a complete matching body for the approved request. A lost reply never frees the key.',
    'The source closes only after every requirement, decision and link was read back from the survivor. A dependent never waits for nothing.',
    'One proof is opened again at most once and raised at most once, whatever report, reader, retry or check of Tickets comes. A report counts only for the proof that it was compared with. A proof from before a known failure opens nothing again, also not for another report. A reminder, an unclear match or a report from before the proof changes nothing.',
    'A repeat never raises work with a hold, an explicit place or an unknown rank. A right that ended opens and raises nothing.',
    'A cycle, a missing decision or a changed ticket stops the transfer and leaves the source open.',
  ],
  progress: 'With atomic keyed creation, access and full reads, one ticket appears and holds the needs of both hosts. ' +
    'A separate body write can be confirmed once the original approved content is readable at its target. ' +
    'While its grant stays and nobody edits the tickets, a transfer can finish from every state, also after a lost request or reply, once the open decision has an answer. Without keyed creation a proposal waits for a person.',
  exclusions: [
    'Whether two outcomes mean the same, and whether the search finds other words for them (a blind comparison with real tickets).',
    'Whether a real tracker offers keyed creation. GitHub search and labels do not (live check, INTAKE.md).',
    'A later owner reads the ticket itself. It gets no second message about an older extension.',
    'A cycle that does not touch the survivor. It was there before the transfer.',
    'Claims on the work (BO-03), the edit itself (BO-07), closing rules (BO-09) and Requests (BO-15).',
  ],
  tickets: {
    'V1-08-A': 'plan: extend the recovery ticket by the missing restore check and keep the export ticket, although it shares the file. Nothing is written.',
    'V1-08-B': 'plan: revision 7 to 8, or owner generation 4 to 6 with the first owner back, is stale. Creating beside a match in any searched project without a reason gives reasonRequired.',
    'V1-08-C': 'transfer and join: the source stays open after an interruption, keeps blocker and dependent, and a cycle shows its path.',
    'V1-08-D': 'step: two submissions and a lost reply give one ticket, one extension and one message. readBack: even an acknowledged create needs the matching body. Test the actual tracker separately.',
  },
} as const

const needs = ['autosave', 'restore'] as const
type Need = typeof needs[number]
export type Coverage = 'verified' | 'promised' | 'none' | 'unknown'
export type Claim = { holder: string, generation: number } | null | 'unknown'
export type Ticket = { project: string, ref: string, revision: number, claim: Claim, covers: Record<Need, Coverage>, similar: boolean, other: readonly string[] }
export type Search = { scope: readonly string[], complete: boolean, tickets: readonly Ticket[] }
// project is the only place that the proposal may change.
export type Proposal = { project: string, actor: string, text: string, create: boolean, reason?: string }
export type Plan = { is: 'incomplete' | 'stale' | 'reasonRequired' } | { is: 'cite', cited: string[] } |
  { is: 'reuse' | 'extend' | 'consolidate' | 'create', targets: string[], related: string[], missing: Need[], preserve: string[] }
export type WeakerPlan = 'similar words match' | 'partial search is enough' | 'unknown owner is free' | 'unknown coverage is none' | 'ignore the revision' | 'ignore the holder' |
  'compare only the holder' |
  'ignore new tickets' | 'ignore lost tickets' | 'ignore the proposal' | 'ignore the actor' | 'ignore the scope' | 'no reason needed' | 'forget other outcomes' | 'promised is verified' |
  'one shared need combines' |
  'keep only outcomes of matches' | 'name a ticket for each need' | 'an absent field is fine' |
  'another project may be changed' | 'another project never counts' |
  'cite every match' | 'take covered needs again' | 'every new ticket needs a reason' |
  'every match is a duplicate' | 'hide related work' | 'ignore the project' | 'ignore the action' | 'ignore the reason' | 'a ticket outside the scope is fine'

const name = (ticket: Ticket) => JSON.stringify([ticket.project, ticket.ref])
const holder = (claim: Claim) => claim && claim !== 'unknown' ? claim.holder : ''
const generation = (claim: Claim) => claim && claim !== 'unknown' ? claim.generation : 0

// Whether a search has a gap: not complete, a missing field, an unknown owner or unknown coverage.
function hasGap(people: readonly Proposal[], both: readonly Search[], weaker?: WeakerPlan) {
  if (both.some(search => !search.complete || !people.every(item => search.scope.includes(item.project))) && weaker !== 'partial search is enough') return true
    if (both.some(search => search.tickets.some(ticket => !search.scope.includes(ticket.project))) && weaker !== 'a ticket outside the scope is fine') return true
  // Everything but the reason is required. A missing field is unknown.
  const unnamed = (ticket: Ticket) => !ticket.project || !ticket.ref || ticket.revision === undefined || ticket.claim === undefined || needs.some(need => !ticket.covers?.[need]) ||
    !ticket.other || ticket.similar === undefined
  if (weaker !== 'an absent field is fine' && (!people.every(item => item.project && item.actor && item.text && item.create !== undefined) ||
    both.some(search => search.tickets.some(unnamed) || new Set(search.tickets.map(name)).size < search.tickets.length))) return true
  if (both.some(search => search.tickets.some(ticket => ticket.claim === 'unknown')) && weaker !== 'unknown owner is free') return true
  return both.some(search => search.tickets.some(ticket => needs.some(need => ticket.covers[need] === 'unknown'))) && weaker !== 'unknown coverage is none'
}

// Whether anything that the reviewer saw is different now.
function changedSince(proposal: Proposal, reviewed: { by: Proposal, search: Search }, fresh: Search, weaker?: WeakerPlan) {
  const old = new Map(reviewed.search.tickets.map(ticket => [name(ticket), ticket])), now = new Map(fresh.tickets.map(ticket => [name(ticket), ticket]))
  return [
    proposal.project !== reviewed.by.project && weaker !== 'ignore the project', proposal.create !== reviewed.by.create && weaker !== 'ignore the action',
    (proposal.reason ?? '') !== (reviewed.by.reason ?? '') && weaker !== 'ignore the reason',
    proposal.actor !== reviewed.by.actor && weaker !== 'ignore the actor', proposal.text !== reviewed.by.text && weaker !== 'ignore the proposal',
    JSON.stringify([...reviewed.search.scope].sort()) !== JSON.stringify([...fresh.scope].sort()) && weaker !== 'ignore the scope',
    [...now.keys()].some(key => !old.has(key)) && weaker !== 'ignore new tickets', [...old.keys()].some(key => !now.has(key)) && weaker !== 'ignore lost tickets',
    [...now].some(([key, ticket]) => old.has(key) && (
      (old.get(key)!.revision !== ticket.revision && weaker !== 'ignore the revision') || (holder(old.get(key)!.claim) !== holder(ticket.claim) && weaker !== 'ignore the holder') ||
      (generation(old.get(key)!.claim) !== generation(ticket.claim) && weaker !== 'compare only the holder'))),
  ].some(Boolean)
}

/** Proposes one action for the reviewed need, or says why the review cannot be used. */
export function plan(proposal: Proposal, reviewed: { by: Proposal, search: Search }, fresh: Search, weaker?: WeakerPlan): Plan {
  if (hasGap([proposal, reviewed.by], [reviewed.search, fresh], weaker)) return { is: 'incomplete' }
  if (changedSince(proposal, reviewed, fresh, weaker)) return { is: 'stale' }
  const has = (ticket: Ticket, need: Need) => ['verified', 'promised'].includes(ticket.covers[need]) || (weaker === 'similar words match' && ticket.similar)
  const tickets = [...reviewed.search.tickets].sort((a, b) => name(a) < name(b) ? -1 : 1), covers = (ticket: Ticket) => needs.filter(need => has(ticket, need)).join()
  // Work of another searched project counts, but only a ticket of this project can be a target.
  const here = tickets.filter(ticket => ticket.project === proposal.project || weaker === 'another project may be changed'), matches = here.filter(covers)
  const counted = weaker === 'another project never counts' ? here : tickets

  const preserve = weaker === 'forget other outcomes' ? [] : (weaker === 'keep only outcomes of matches' ? matches : here).flatMap(ticket => ticket.other)
  const missing = needs.filter(need => !counted.some(ticket => has(ticket, need)))
  const propose = (is: 'reuse' | 'extend' | 'consolidate' | 'create', targets: Ticket[], open: Need[] = missing): Plan => ({ is, targets: targets.map(name),
    related: weaker === 'hide related work' ? [] : tickets.filter(ticket => covers(ticket) && !targets.includes(ticket)).map(name), missing: open, preserve })
  const verified = (ticket: Ticket, need: Need) => ticket.covers[need] === 'verified' || (weaker === 'promised is verified' && ticket.covers[need] === 'promised')
  if (needs.every(need => counted.some(ticket => verified(ticket, need)))) return { is: 'cite',
    cited: counted.filter(ticket => weaker === 'cite every match' ? covers(ticket) : needs.some(need => verified(ticket, need))).map(name) }
  if (proposal.create && (counted.some(covers) || weaker === 'every new ticket needs a reason')) return proposal.reason?.trim() || weaker === 'no reason needed' ? propose('create', [], [...needs]) : { is: 'reasonRequired' }
  // Tickets with the same needs are a duplicate for a person to review. One group at a time, and a partial overlap is not one.
  const twins = matches.filter(ticket => matches.some(other => other !== ticket && covers(other) === covers(ticket))), group = twins.filter(ticket => covers(ticket) === covers(twins[0]))
  if (weaker === 'one shared need combines' && needs.some(need => matches.filter(ticket => has(ticket, need)).length > 1)) return propose('consolidate', matches)
  if (group.length) return propose('consolidate', weaker === 'every match is a duplicate' ? matches : group)
  // An open need with no ticket to extend here gets its own ticket. It takes nothing that is covered elsewhere.
  if (missing.length && !matches.length) return propose('create', [], weaker === 'take covered needs again' ? [...needs] : missing)
  return propose(missing.length ? 'extend' : 'reuse', weaker === 'name a ticket for each need' ? matches.flatMap(ticket => needs.filter(need => has(ticket, need)).map(() => ticket)) : matches)
}

// The third ticket: none, one with the same or other needs in this project, and one in another project that covers one need or both.
const thirds = [undefined, ['A', 'promised', 'none'], ['A', 'none', 'verified'], ['A', 'promised', 'promised'], ['B', 'verified', 'promised'],
  ['B', 'verified', 'verified'], ['B', 'promised', 'none']] as const
const levels: Coverage[] = ['verified', 'promised', 'none', 'unknown']
const changes = ['nothing', 'revision', 'other holder', 'holder came back', 'owner unknown', 'new ticket', 'lost ticket', 'partial', 'other proposal', 'other actor', 'other project',
  'other action', 'other reason', 'outside the scope', 'wider scope', 'project left out'] as const
function planAll(weaker?: WeakerPlan, stopAt?: string) {
  const count: Record<string, number> = {}, found = new Set<string>()
  for (const a of levels) for (const b of levels) for (const c of levels) for (const d of levels) for (const similar of [true, false]) for (const create of [true,
    false]) for (const reason of [undefined, 'a separate file format'])
    for (const change of changes) for (const third of change === 'nothing' ? thirds : [undefined]) {
      if (stopAt && found.has(stopAt)) return { count, found }
      const recovery: Ticket = { project: 'A', ref: '9', revision: 7, claim: { holder: 'lee', generation: 4 }, covers: { autosave: a, restore: b }, similar, other: ['decision D1'] }
      const download: Ticket = { project: 'A', ref: '12', revision: 2, claim: null, covers: { autosave: c, restore: d }, similar, other: ['export check'] }
      const extra: Ticket[] = third ? [{ project: third[0], ref: '15', revision: 1, claim: null, covers: { autosave: third[1], restore: third[2] }, similar, other: ['third'] }] : []
      const by: Proposal = { project: 'A', actor: 'ann', text: 'v1', create, reason }, search: Search = { scope: ['A', 'B'], complete: true, tickets: [recovery, download, ...extra] }
      const one = (more: Partial<Ticket>): Search => ({ ...search, tickets: [...extra, download, { ...recovery, ...more }] })
      const fresh: Search = change === 'revision' ? one({ revision: 8 }) : change === 'other holder' ? one({ claim: { holder: 'sam',
        generation: 4 } }) : change === 'holder came back' ? one({ claim: { holder: 'lee', generation: 6 } }) :
        change === 'owner unknown' ? one({ claim: 'unknown' }) : change === 'new ticket' ? { ...search, tickets: [...search.tickets, { ...download, ref: '13' }] } :
        change === 'lost ticket' ? { ...search, tickets: [recovery] } : change === 'partial' ? { ...search, complete: false } : change === 'wider scope' ? { ...search, scope: ['A', 'B',
          'C'] } : change === 'project left out' ? { ...search, scope: ['B'] } : change === 'outside the scope' ? { ...search,
        tickets: [...search.tickets, { ...download, project: 'C' }] } : one({})
      const asked = { ...by, ...(change === 'other proposal' && { text: 'v2' }), ...(change === 'other actor' && { actor: 'ben' }), ...(change === 'other project' && { project: 'B' }),
        ...(change === 'other action' && { create: !create }), ...(change === 'other reason' && { reason: 'a new reason' }) }
      const got = plan(asked, { by, search }, fresh, weaker)
      count[got.is] = (count[got.is] ?? 0) + 1
      if (!weaker) assert.deepEqual(plan(asked, { by, search: { ...search, tickets: [...extra, download, recovery] } }, fresh), got)
      // Judged on what was shown to the reviewer and what happened since.
      const gap = change === 'partial' || change === 'project left out' || change === 'outside the scope' || change === 'owner unknown' || [a, b, c, d].includes('unknown')
      if (gap && got.is !== 'incomplete') found.add('gap taken as an answer')
      if (!gap && change !== 'nothing' && got.is !== 'stale') found.add('old review used')
      if (gap || change !== 'nothing') continue
      if (got.is === 'incomplete' || got.is === 'stale') found.add('good review refused')
      // Each ticket with its two needs. What it covers, who covers something, who may change here, and what nobody covers.
      const rows = [[a, b, '["A","9"]'], [c, d, '["A","12"]'], ...third ? [[third[1], third[2], `["${third[0]}","15"]`]] : []]
      const needsOf = (ref: string) => { const row = rows.find(item => item[2] === ref); return row ? (row[0] === 'none' ? '' : 'a') + (row[1] === 'none' ? '' : 'r') : '' }
      const all = rows.map(row => row[2]).filter(needsOf).sort(), own = all.filter(ref => ref.startsWith('["A"')), open = needs.filter((_, i) => rows.every(row => row[i] === 'none'))
      const finished = [0, 1].every(i => rows.some(row => row[i] === 'verified'))
      if (finished && got.is !== 'cite') found.add('finished work done again')
      if (got.is === 'cite') {
        if (!finished) found.add('promise taken as a result')
        else if (got.cited.join() !== rows.filter(row => row.includes('verified')).map(row => row[2]).sort().join()) found.add('wrong source named')
        continue
      }
      if (got.is === 'reasonRequired' && !(create && !reason && all.length)) found.add('reason asked for nothing')
      if (create && !reason && all.length && got.is !== 'reasonRequired') found.add('second producer without a reason')
      if (!('missing' in got)) continue
      if (got.targets.some(ref => !own.includes(ref))) found.add(all.length ? 'other project changed' : 'separate work combined')
      if ([...got.targets, ...got.related].sort().join() !== all.join()) found.add('related work hidden')
      if (got.preserve.join('; ') !== ['export check', ...third?.[0] === 'A' ? ['third'] : [], 'decision D1'].join('; ')) found.add('outcome dropped')
      // A person who gives a reason gets a ticket for everything. In each other answer only the open needs are left to do.
      const wanted = create ? needs : open
      if (wanted.some(need => !got.missing.includes(need))) found.add('need lost')
      if (got.missing.some(need => !wanted.includes(need))) found.add('covered need taken again')
      const alike = own.filter(ref => own.some(other => other !== ref && needsOf(other) === needsOf(ref)))
      const right = create ? 'create' : alike.length ? 'consolidate' : !open.length ? 'reuse' : own.length ? 'extend' : 'create'
      if (got.is === 'consolidate' && (got.targets.length < 2 || got.targets.some(ref => needsOf(ref) !== needsOf(got.targets[0])))) found.add('partial overlap combined')
      else if (got.is !== right) found.add('wrong action')
      else if (got.targets.join() !== (right === 'create' ? [] : right === 'consolidate' ? own.filter(ref => needsOf(ref) === needsOf(got.targets[0])) : own).join()) found.add('wrong producers')
    }
  return { count, found }
}

test('BO-08 bounded: every coverage of two needs by two tickets, and every change since the review', () => {
  const { count, found } = planAll()
  assert.deepEqual([...found], [])
  assert.deepEqual(count, { cite: 2_168, stale: 7_128, incomplete: 33_392, reasonRequired: 590, create: 602, consolidate: 560, reuse: 560, extend: 56 })
  const ticket: Ticket = { project: 'A', ref: '9', revision: 7, claim: null, covers: { autosave: 'promised', restore: 'none' }, similar: false, other: [] }
  const by: Proposal = { project: 'A', actor: 'ann', text: 'v1', create: false }, search: Search = { scope: ['A', 'B'], complete: true, tickets: [ticket] }
  const ask = (tickets: readonly Ticket[], who = by, weaker?: WeakerPlan) => plan(who, { by: who, search: { ...search, tickets } }, { ...search, tickets }, weaker).is
  assert.deepEqual([ask([ticket]), ask([ticket, ticket]), ask([ticket, { ...ticket, project: 'B' }])], ['extend', 'incomplete', 'extend'])
  const full = (tickets: readonly Ticket[], weaker?: WeakerPlan) => { const got = plan(by, { by, search: { ...search, tickets } }, { ...search, tickets },
    weaker); return 'targets' in got ? [got.is, got.targets, got.related] : got.is }
  const [nine, ten, other] = ['["A","9"]', '["A","10"]', '["A","11"]'], twin = { ...ticket, ref: '10' }, third: Ticket = { ...ticket, ref: '11', covers: { autosave: 'none', restore: 'promised' } }
    // The review allowed an extension. The same person may not turn it into a new ticket with a fresh reason, nor change one of the two.
  for (const change of [{ create: true, reason: 'new' }, { create: true }, { reason: 'new' }]) assert.equal(plan({ ...by, ...change }, { by, search }, search).is, 'stale')
  assert.equal(plan({ ...by, create: true, reason: 'new' }, { by: { ...by, reason: 'new' }, search }, search, 'ignore the action').is, 'create')
  // The same need in another project is named and left alone.
  assert.deepEqual(full([ticket, { ...ticket, project: 'B' }]), ['extend', [nine], ['["B","9"]']])
  // Two real duplicates, and a third ticket with another need. It is related and stays open.
  assert.deepEqual([full([ticket, twin, third]), full([ticket, twin, third], 'every match is a duplicate')], [['consolidate', [ten, nine], [other]], ['consolidate', [ten, other, nine], []]])
  // Two groups of duplicates: one group at a time.
  assert.deepEqual(full([ticket, twin, third, { ...third, ref: '12' }]), ['consolidate', [ten, nine], [other, '["A","12"]']])

  for (const name of Object.keys(ticket)) assert.equal(ask([{ ...ticket, [name]: undefined }]), 'incomplete', name)
  for (const name of needs) assert.equal(ask([{ ...ticket, covers: { ...ticket.covers, [name]: undefined } }]), 'incomplete', name)
  for (const name of Object.keys(by)) assert.equal(ask([ticket], { ...by, [name]: undefined }), 'incomplete', name)
  assert.equal(ask([{ ...ticket, revision: undefined! }], by, 'an absent field is fine'), 'extend')
  assert.equal(ask([ticket], { ...by, create: true, reason: ' ' }), 'reasonRequired')
  assert.equal(plan(by, { by, search: { ...search, scope: [] } }, search).is, 'incomplete')
  assert.equal(plan(by, { by, search: { ...search, scope: ['A', 'B,C'] } }, { ...search, scope: ['A', 'B', 'C'] }).is, 'stale')
})

test('BO-08 regression: work of another searched project is cited or reused, and only this project is changed', () => {
  const at = (project: string, autosave: Coverage, restore: Coverage, ref = '2'): Ticket => ({ project, ref, revision: 1, claim: null, covers: { autosave, restore }, similar: false, other: [] })
  const ask = (tickets: readonly Ticket[], more: Partial<Proposal> = {}, weaker?: WeakerPlan) => {
    const by: Proposal = { project: 'A', actor: 'ann', text: 'v1', create: false, ...more }, search: Search = { scope: ['A', 'B'], complete: true, tickets }
    const got = plan(by, { by, search }, search, weaker)
    return got.is === 'cite' ? [got.is, got.cited] : 'targets' in got ? [got.is, got.targets, got.related, got.missing] : [got.is]
  }
  const b = '["B","2"]', a = '["A","2"]', done = [at('B', 'verified', 'verified')], promised = [at('B', 'promised', 'promised')], half = [at('B', 'promised', 'none')]
  // Finished elsewhere, in one ticket or in two projects together. A reason for a new ticket changes nothing.
  assert.deepEqual([ask(done), ask(done, { create: true, reason: 'new' }), ask([at('A', 'verified', 'none'), at('B', 'none', 'verified')])], [['cite', [b]], ['cite', [b]], ['cite', [a, b]]])
  assert.deepEqual(ask(done, {}, 'another project never counts'), ['create', [], [b], ['autosave', 'restore']])
  // Promised elsewhere: nothing to write here.
  assert.deepEqual([ask(promised), ask(promised, { create: true }), ask(promised, { create: true, reason: 'new' })],
    [['reuse', [], [b], []], ['reasonRequired'], ['create', [], [b], ['autosave', 'restore']]])
  assert.deepEqual(ask(promised, { create: true }, 'another project never counts'), ['create', [], [b], ['autosave', 'restore']])
  // One need is covered elsewhere and nobody has the other: a new ticket here with only that need, or an extension of the match here.
  assert.deepEqual([ask(half), ask(half, { create: true }), ask([...half, at('A', 'promised', 'none')])],
    [['create', [], [b], ['restore']], ['reasonRequired'], ['extend', [a], [b], ['restore']]])
  // Each project has one need. Both are reused, and no ticket is extended by the need of the other.
  assert.deepEqual(ask([...half, at('A', 'none', 'promised')]), ['reuse', [a], [b], []])
  // Two duplicates here and the same work elsewhere: only the two of this project are named for consolidation.
  assert.deepEqual(ask([...promised, at('A', 'promised', 'promised'), at('A', 'promised', 'promised', '3')]), ['consolidate', [a, '["A","3"]'], [b], []])
})

test('BO-08 negative control: each weaker review proposes something wrong', () => {
  const expected: Record<Exclude<WeakerPlan, 'an absent field is fine'>, string> = {
    'similar words match': 'separate work combined', 'partial search is enough': 'gap taken as an answer', 'unknown owner is free': 'gap taken as an answer',
      'unknown coverage is none': 'gap taken as an answer',
    'ignore the revision': 'old review used', 'ignore the holder': 'old review used', 'compare only the holder': 'old review used', 'ignore new tickets': 'old review used',
      'ignore lost tickets': 'old review used',
    'ignore the proposal': 'old review used', 'ignore the actor': 'old review used', 'ignore the scope': 'old review used', 'no reason needed': 'second producer without a reason',
      'forget other outcomes': 'outcome dropped',
    'promised is verified': 'promise taken as a result', 'one shared need combines': 'partial overlap combined',
    'keep only outcomes of matches': 'outcome dropped', 'name a ticket for each need': 'wrong producers', 'another project may be changed': 'other project changed',
    'another project never counts': 'finished work done again', 'cite every match': 'wrong source named', 'take covered needs again': 'covered need taken again',
    'every new ticket needs a reason': 'reason asked for nothing',
      'every match is a duplicate': 'partial overlap combined',
    'hide related work': 'related work hidden', 'ignore the project': 'old review used', 'ignore the action': 'old review used', 'ignore the reason': 'old review used',
      'a ticket outside the scope is fine': 'gap taken as an answer',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(planAll(weaker as WeakerPlan, fault).found.has(fault), weaker)
})

export type Host = 'h1' | 'h2'
export type Project = 'g1' | 'g2'
type Item = { revision: number, generation: number, needs: readonly Host[], messages: Partial<Record<Host, 'owed' | number>> }
type Request = { host: Host, project: Project, kind: 'create' | 'extend', revision: number, generation: number, at: 'travelling' | 'handled' }
export type State = { keyed: boolean, granted: Record<Project, boolean>, tickets: Record<Project, Item | null>, requests: readonly Request[]
  // What each host last saw in each project. null: nothing reliable.
  saw: Record<Host, Record<Project, Seen>> }
type Seen = 'none' | { revision: number, generation: number, mine: boolean } | null
export type Action = { do: 'look', host: Host, project: Project, full: boolean } | { do: 'submit', host: Host, project: Project } | { do: 'arrive' | 'vanish' | 'reply', at: number }
  | { do: 'message', host: Host } | { do: 'host lost', host: Host } | { do: 'new owner' } | { do: 'revoke', project: Project }
export type Weaker = 'create without a key' | 'nothing found means create again' | 'title is the key' | 'partial look is enough' | 'late write ignores the grant' |
  'ignore the generation at the edit' | 'ignore the revision at the edit' |
  'send the message again' | 'submit without a grant' | 'look without a grant' | 'one grant fits all' | 'message without a grant' |
  'no look at another project' | 'one look fits all projects'

const blind: Record<Project, Seen> = { g1: null, g2: null }
const begin = (keyed: boolean): State => ({ keyed, granted: { g1: true, g2: true }, tickets: { g1: null, g2: null }, requests: [], saw: { h1: blind, h2: blind } })

/** Makes one step of a host, the tracker or an owner. Undefined means that this cannot happen now. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } })
  const see = (host: Host, project: Project, seen: Seen) =>
    seen === s.saw[host][project] ? {} : { saw: { ...s.saw, [host]: { ...s.saw[host], [project]: seen } } }
  const may = (project: Project) => s.granted[project] || (weaker === 'one grant fits all' && (s.granted.g1 || s.granted.g2))
  switch (a.do) {
    case 'look': {
      if (a.project === 'g2' && s.tickets.g2) return
      if (!may(a.project) && weaker !== 'look without a grant') return to('denied', see(a.host, a.project, null))
      if (!a.full && weaker !== 'partial look is enough') return to('incomplete', see(a.host, a.project, null))
      const item = a.full ? s.tickets[a.project] : null
      return to(item ? 'found' : 'none', see(a.host, a.project, item ? { revision: item.revision, generation: item.generation, mine: item.needs.includes(a.host) } : 'none'))
    }
    case 'submit': {
      if (!may(a.project) && weaker !== 'submit without a grant') return to('denied')
      const own = s.saw[a.host][a.project]
      const saw = own ?? (weaker === 'no look at another project' && a.project === 'g2' ? 'none' : weaker === 'one look fits all projects' ? s.saw[a.host].g1 : null)
      if (!saw) return to('incomplete')
      if (saw !== 'none' && saw.mine) return to('already there')
      if (saw === 'none' && !s.keyed && weaker !== 'create without a key') return to('proposal only')
      if (s.requests.length === 2 || (a.project === 'g2' && s.tickets.g2)) return
      const kind = saw === 'none' ? 'create' : 'extend'
      return to('sent', { requests: [...s.requests, { host: a.host, project: a.project, kind, revision: saw === 'none' ? 0 : saw.revision,
        generation: saw === 'none' ? 0 : saw.generation, at: 'travelling' }] })
    }
    case 'arrive': {
      const request = s.requests[a.at]
      if (request?.at !== 'travelling') return
      const handled = s.requests.map((item, i) => i === a.at ? { ...item, at: 'handled' as const } : item), done = (answer: string, item?: Item) =>
        to(answer, { requests: handled, ...(item && { tickets: { ...s.tickets, [request.project]: item } }) })
      if (!may(request.project) && weaker !== 'late write ignores the grant') return done('denied')
      const item = s.tickets[request.project]
      if (request.kind === 'create') {
        if (weaker === 'title is the key' && (s.tickets.g1 || s.tickets.g2)) return done('exists')
        // Without a key the tracker makes a second ticket. The generation 9 marks it.
        if (item) return s.keyed && weaker !== 'nothing found means create again' ? done('exists') : done('created', { ...item, generation: 9 })
        return done('created', { revision: 1, generation: 1, needs: [request.host], messages: {} })
      }
      if (!item || (item.revision !== request.revision && weaker !== 'ignore the revision at the edit') || (item.generation !== request.generation &&
        weaker !== 'ignore the generation at the edit')) return done('stale')
      return done('extended', { ...item, revision: item.revision + 1, needs: [...new Set([...item.needs, request.host])].sort(), messages: { ...item.messages,
        [request.host]: item.messages[request.host] ?? 'owed' } })
    }
    case 'vanish': return s.requests[a.at]?.at === 'travelling' ? to('nothing', { requests: s.requests.filter((_, i) => i !== a.at) }) : undefined
    // A reply only tells its host to look again. A lost reply is a host that never looks.
    case 'reply': return s.requests[a.at]?.at === 'handled' ? to('look again', { requests: s.requests.filter((_, i) => i !== a.at), ...see(s.requests[a.at].host, s.requests[a.at].project, null) }) : undefined
    case 'message': {
      const item = s.tickets.g1, owed = item?.messages[a.host]
      if (!item || owed === undefined) return
      if (!may('g1') && weaker !== 'message without a grant') return to('denied')
      if (owed !== 'owed' && weaker !== 'send the message again') return to('already told')
      return to('told', { tickets: { ...s.tickets, g1: { ...item, messages: { ...item.messages, [a.host]: owed === 'owed' ? 1 : owed + 1 } } } })
    }
    case 'host lost': return to('done', { saw: { ...s.saw, [a.host]: blind } })
    case 'new owner': return s.tickets.g1 && s.tickets.g1.generation === 1 ? to('done', { tickets: { ...s.tickets, g1: { ...s.tickets.g1, generation: 2 } } }) : undefined
    // A grant for g2 has no use once its ticket is there.
    case 'revoke': return s.granted[a.project] && !(a.project === 'g2' && s.tickets.g2) ? to('done', { granted: { ...s.granted, [a.project]: false } }) : undefined
  }
}

const hosts = ['h1', 'h2'] as const
const actions: Action[] = [...hosts.flatMap((host): Action[] => [{ do: 'look', host, project: 'g1', full: true }, { do: 'submit', host, project: 'g1' }, { do: 'message', host }]),
  // Both leave a host without reliable knowledge.
  { do: 'look', host: 'h1', project: 'g1', full: false }, { do: 'host lost', host: 'h2' }, { do: 'look', host: 'h1', project: 'g2', full: true },
  { do: 'submit', host: 'h1', project: 'g2' }, ...[0, 1].flatMap(at => (['arrive', 'vanish', 'reply'] as const).map(name => ({ do: name, at }))), { do: 'new owner' }, { do: 'revoke',
    project: 'g1' }, { do: 'revoke', project: 'g2' }]

// Written from the promises, on the tickets that exist. It never calls step.
function broken(before: State, a: Action, after: State, answer: string) {
  if (answer === 'sent' && a.do === 'submit' && !before.granted[a.project]) return 'write without a grant'
  if (a.do === 'look' && !before.granted[a.project] && after.saw[a.host][a.project]) return 'read without a grant'
  if (answer === 'sent' && a.do === 'submit' && !before.saw[a.host][a.project]) return 'sent without a look at this project'
  if (a.do === 'look' && !a.full && after.saw[a.host][a.project]) return 'sent on a partial search'
  for (const project of ['g1', 'g2'] as const) {
    const old = before.tickets[project], now = after.tickets[project]
    if (old === now || JSON.stringify(old) === JSON.stringify(now)) continue
    if (['arrive', 'message'].includes(a.do) && !before.granted[project]) return 'write without a grant'
    if (a.do === 'arrive' && before.requests[a.at].project !== project) return 'wrong project'
    if (now?.generation === 9) return 'second ticket'
    if (old && a.do === 'arrive' && (before.requests[a.at].revision !== old.revision || before.requests[a.at].generation !== old.generation)) return 'edit on an old review'
    if (old && old.needs.some(host => !now!.needs.includes(host))) return 'need lost'
    if (Object.values(now!.messages).some(value => value !== 'owed' && value > 1)) return 'owner told twice'
    if (a.do === 'arrive' && old && now!.needs.length > old.needs.length && now!.messages[before.requests[a.at].host] !== 'owed') return 'owner not told'
  }
  if (a.do === 'arrive' && before.granted[before.requests[a.at].project] && before.requests[a.at].kind === 'create' && !before.tickets[before.requests[a.at].project] &&
    !after.tickets[before.requests[a.at].project]) return 'other work swallowed'
}

function explore(keyed: boolean, weaker?: Weaker, stopAt?: string) {
  // Most parts of a state stay the same object, so the text of each part is kept.
  const texts = new WeakMap<object, string>(), text = (part: object) => { const old = texts.get(part) ?? JSON.stringify(part); texts.set(part, old); return old }
  const name = (s: State) => text(s.granted) + text(s.tickets) + text(s.requests) + text(s.saw)
  const first = begin(keyed), seen = new Set([name(first)]), queue = [first], answers = new Set<string>(), found = new Set<string>()
  let steps = 0, complete = 0
  for (const before of queue) for (const action of actions) {
    if (stopAt && found.has(stopAt)) break
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.answer)
    if (fault) { found.add(fault); continue }
    // A refusal keeps every part, so there is no new state to look up.
    if ((Object.keys(before) as (keyof State)[]).every(part => before[part] === next.state[part])) continue
    const key = name(next.state)
    if (!seen.has(key)) { seen.add(key); queue.push(next.state); if (next.state.tickets.g1?.needs.length === 2 && next.state.tickets.g2) complete++ }
  }
  return { states: seen.size, steps, answers, complete, found }
}

function run(path: Action[], weaker?: Weaker, keyed = true) {
  let state = begin(keyed)
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const look = (host: Host, project: Project = 'g1'): Action => ({ do: 'look', host, project, full: true }), submit = (host: Host, project: Project = 'g1'): Action => ({ do: 'submit', host, project })
const arrive = (at = 0): Action => ({ do: 'arrive', at }), reply: Action = { do: 'reply', at: 0 }

test('BO-08 allowed: extend recovery by the missing restore, and keep the export that shares its file', () => {
  const search: Search = { scope: ['A'], complete: true, tickets: [
    { project: 'A', ref: '12', revision: 2, claim: { holder: 'sam', generation: 1 }, covers: { autosave: 'none', restore: 'none' }, similar: true, other: ['export check'] },
    { project: 'A', ref: '9', revision: 7, claim: { holder: 'lee', generation: 4 }, covers: { autosave: 'verified', restore: 'none' }, similar: false, other: ['decision D1'] }] }
  const by: Proposal = { project: 'A', actor: 'ann', text: 'v1', create: false }
  assert.deepEqual(plan(by, { by, search }, search), { is: 'extend', targets: ['["A","9"]'], related: [], missing: ['restore'], preserve: ['export check', 'decision D1'] })
  // Both hosts saw nothing. One ticket is made, the other host finds and extends it once.
  const { state, answers } = run([look('h1'), look('h2'), submit('h1'), submit('h2'), arrive(0), arrive(1), reply, reply, look('h2'), submit('h2'), arrive(), { do: 'message',
    host: 'h2' }, { do: 'message', host: 'h2' }, look('h1', 'g2'), submit('h1', 'g2'), arrive(1)])
  assert.deepEqual([answers[4], answers[5], ...answers.slice(10)], ['created', 'exists', 'extended', 'told', 'already told', 'none', 'sent', 'created'])
  assert.deepEqual([state.tickets.g1!.needs, state.tickets.g1!.messages, state.tickets.g2!.needs], [['h1', 'h2'], { h2: 1 }, ['h1']])
})

test('BO-08 refused: no keyed creation, a partial look, a new owner and an ended grant', () => {
  assert.deepEqual(run([look('h1'), submit('h1')], undefined, false).answers.at(-1), 'proposal only')
  assert.deepEqual(run([{ do: 'look', host: 'h1', project: 'g1', full: false }, submit('h1')]).answers, ['incomplete', 'incomplete'])
  const made: Action[] = [look('h1'), submit('h1'), arrive(), reply, look('h2'), submit('h2')]
  assert.equal(run([...made, { do: 'new owner' }, arrive()]).answers.at(-1), 'stale')
  assert.equal(run([...made, { do: 'revoke', project: 'g1' }, arrive()]).answers.at(-1), 'denied')
  // An ended grant also ends the next look, and the other project keeps its own grant.
  assert.deepEqual(run([look('h1'), { do: 'revoke', project: 'g1' }, look('h1'), submit('h1'), look('h1', 'g2'), submit('h1', 'g2')]).answers,
    ['none', 'done', 'denied', 'denied', 'none', 'sent'])
  // A look at one project says nothing about the other. After a reply the host looks again.
  const crossed = [look('h1'), submit('h1', 'g2')], back = [look('h1', 'g2'), submit('h1')]
  assert.deepEqual([crossed, back, [submit('h1', 'g2')]].map(path => run(path).answers.at(-1)), ['incomplete', 'incomplete', 'incomplete'])
  assert.deepEqual([run(crossed, 'one look fits all projects').answers[1], run([submit('h1', 'g2')], 'no look at another project').answers[0]], ['sent', 'sent'])
  assert.deepEqual(run([look('h1', 'g2'), submit('h1', 'g2'), { do: 'revoke', project: 'g2' }, arrive(), reply, submit('h1', 'g2')]).answers.slice(3), ['denied', 'look again', 'denied'])
  assert.deepEqual(run([look('h1'), look('h1', 'g2'), submit('h1'), arrive(), reply, submit('h1'), submit('h1', 'g2')]).answers.slice(5), ['incomplete', 'sent'])
})

test('BO-08 recovery: the first host is lost after the create, and the second finds the same ticket', () => {
  const path: Action[] = [look('h1'), look('h2'), submit('h1'), { do: 'host lost', host: 'h1' }, submit('h2'), arrive(0), arrive(1)]
  const { state, answers } = run([...path, look('h2')])
  assert.deepEqual([answers.slice(5), state.tickets.g1!.needs], [['created', 'exists', 'found'], ['h1']])
  // The visible harm without a key: the empty look was true, but the first create was only late.
  assert.equal(run(path, 'create without a key', false).state.tickets.g1!.generation, 9)
})

test('BO-08 bounded: every order of two submissions, lost hosts and lost replies', () => {
  const keyed = explore(true), plain = explore(false)
  assert.deepEqual([...keyed.found, ...plain.found], [])
  assert.deepEqual([keyed.states, keyed.steps, keyed.complete, plain.states, plain.steps], [53_816, 621_336, 7_072, 32, 288])
  for (const outcome of ['submit sent', 'submit denied', 'submit incomplete', 'submit already there', 'arrive created', 'arrive exists', 'arrive extended', 'arrive stale',
    'arrive denied', 'look denied', 'message told', 'message already told', 'message denied'])
    assert.ok(keyed.answers.has(outcome), outcome)
  assert.ok(plain.answers.has('submit proposal only') && !plain.answers.has('submit sent'))
})

test('BO-08 negative control: each weaker submission breaks its promise', () => {
  const expected: Record<Weaker, string> = { 'create without a key': 'second ticket', 'nothing found means create again': 'second ticket', 'title is the key': 'other work swallowed',
    'partial look is enough': 'sent on a partial search',
    'late write ignores the grant': 'write without a grant', 'ignore the generation at the edit': 'edit on an old review', 'ignore the revision at the edit': 'edit on an old review',
      'send the message again': 'owner told twice',
    'submit without a grant': 'write without a grant', 'look without a grant': 'read without a grant', 'one grant fits all': 'read without a grant',
    'message without a grant': 'write without a grant',
    'no look at another project': 'sent without a look at this project', 'one look fits all projects': 'sent without a look at this project' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker !== 'create without a key', weaker as Weaker, fault).found.has(fault), weaker)
})

// After a durable create reservation, an acknowledgment and the authoritative ticket can disagree.
// Host A loses its state. B knows only the same operation key and the destination's record.
type BodyEvidence = { address: string, revision: string, complete: boolean, request: string, body: string }
type BodyFault = 'trust reply' | 'trust another target' | 'reuse prior success' | 'forget unresolved key'
function readBack(lost: boolean, observations: (BodyEvidence | null)[], fault?: BodyFault) {
  let reserved = false, writes = 0, confirmed = false
  const outcomes = observations.map((read, i) => {
    const first = !reserved
    if (first) writes++
    reserved = true
    const receipt = first && (i > 0 || !lost)
    const match = read !== null && read.complete && read.revision.length > 0 &&
      (read.address === 'project/key/1' || fault === 'trust another target') &&
      read.request === 'approved' && read.body === 'expected text'
    confirmed = match || (fault === 'trust reply' && receipt) || (fault === 'reuse prior success' && confirmed)
    if (!confirmed && fault === 'forget unresolved key') reserved = false
    return confirmed ? 'verified' : 'unresolved'
  })
  return { outcomes, writes }
}

const matchingBody = { address: 'project/key/1', revision: 'r1', complete: true, request: 'approved', body: 'expected text' }
function checkBodies(fault?: BodyFault) {
  const bad = [null, { ...matchingBody, complete: false }, { ...matchingBody, revision: '' },
    { ...matchingBody, address: 'project/key/2' }, { ...matchingBody, request: 'different' }, { ...matchingBody, body: 'different' }]
  const pages = [...bad, matchingBody]
  let cases = 0
  for (const lost of [true, false]) for (const a of pages) for (const b of pages) {
    const { outcomes, writes } = readBack(lost, [a, b, matchingBody], fault)
    const expected = [a, b, matchingBody].map(page => page === matchingBody ? 'verified' : 'unresolved')
    assert.deepEqual(outcomes, expected, 'only the current matching body establishes success')
    assert.equal(writes, 1, 'unverified creation repeated')
    cases++
  }
  return cases
}

test('BO-08 bounded: two hosts and a final matching read under either create reply outcome', () => {
  assert.equal(checkBodies(), 98)
})

test('BO-08 negative control: acknowledgment, scope, prior success and repeat creation', () => {
  for (const fault of ['trust reply', 'trust another target', 'reuse prior success'] as const)
    assert.throws(() => checkBodies(fault), /only the current matching body/)
  assert.throws(() => checkBodies('forget unresolved key'), /unverified creation repeated/)
})

// [x, y]: x needs y. Replace the source by the survivor and look for a path back.
export type Link = readonly [string, string]
/** Replaces the source by the survivor in all links, or shows the path of a cycle. */
export function join(links: readonly Link[], source: string, survivor: string, weaker?: 'look only at direct links' | 'write the self-link'): { links: Link[],
  dropped: Link[] } | { cycle: string[] } | 'invalid' {
  if (!source || !survivor || source === survivor || links.some(([from, to]) => !from || !to || from === to)) return 'invalid'
  // A link that is listed twice is one link.
  const move = (name: string) => name === source ? survivor : name, self = ([from, to]: Link) => move(from) === move(to) && weaker !== 'write the self-link'
  const next = [...new Set(links.filter(link => !self(link)).map(([from, to]) => JSON.stringify([move(from), move(to)])))].sort().map(text => JSON.parse(text) as Link)
  const paths = [[survivor]]
  for (const path of paths) for (const [from, to] of next) if (from === path.at(-1)) {
    if (to === survivor && weaker !== 'write the self-link') return { cycle: [...path, to] }
    if (!path.includes(to) && weaker !== 'look only at direct links') paths.push([...path, to])
  }
  return { links: next, dropped: [...new Set(links.filter(self).map(link => JSON.stringify(link)))].sort().map(text => JSON.parse(text) as Link) }
}

test('BO-08 bounded: every graph of four tickets joins without a cycle through the survivor, or shows the path', () => {
  const names = ['A', 'B', 'C', 'D'], every: Link[] = names.flatMap(from => names.filter(to => to !== from).map(to => [from, to] as const))
  const missed = { 'look only at direct links': 0, 'write the self-link': 0 }
  let joined = 0, cycles = 0
  for (let n = 0; n < 2 ** every.length; n++) {
    const links = every.filter((_, i) => n >> i & 1), got = join(links, 'A', 'B')
    // Independent: A and B are one place. Can it reach itself through C or D?
    const at = (from: string, to: string) => links.some(link => link[0] === from && link[1] === to), out = (x: string) => at('A', x) || at('B', x), back = (x: string) => at(x, 'A') || at(x, 'B')
    const loop = ['C', 'D'].some(x => out(x) && back(x)) || (out('C') && at('C', 'D') && back('D')) || (out('D') && at('D', 'C') && back('C'))
    assert.ok(typeof got === 'object')
    assert.equal('cycle' in got, loop)
    // The links that must stand afterwards, name by name.
    const near = ['C', 'D'], expected = [...near.filter(out).map(x => 'B' + x), ...near.flatMap(x => [...back(x) ? [x + 'B'] : [], ...near.filter(y => at(x, y)).map(y => x + y)])]
    if ('cycle' in got) {
      cycles++
      assert.ok(got.cycle[0] === 'B' && got.cycle.at(-1) === 'B' && got.cycle.length > 2 && got.cycle.slice(1).every((to, i) => expected.includes(got.cycle[i] + to)))
    } else {
      joined++
      assert.deepEqual([got.links.map(link => link.join('')), got.dropped.map(link => link.join(''))], [expected.sort(), [...at('A', 'B') ? ['AB'] : [], ...at('B', 'A') ? ['BA'] : []]])
    }
    for (const weaker of ['look only at direct links', 'write the self-link'] as const) {
      const other = join(links, 'A', 'B', weaker)
      if (typeof other === 'object' && 'links' in other && (loop || other.links.some(([from, to]) => from === to))) missed[weaker]++
    }
  }
  assert.deepEqual([joined, cycles, missed], [640, 3_456, { 'look only at direct links': 3_456, 'write the self-link': 3_936 }])
  assert.deepEqual(join([['A', 'C'], ['C', 'D'], ['D', 'B']], 'A', 'B'), { cycle: ['B', 'C', 'D', 'B'] })
  assert.deepEqual(join([['A', 'C'], ['D', 'A']], 'A', 'B'), { links: [['B', 'C'], ['D', 'B']], dropped: [] })
  assert.deepEqual(join([['A', 'B'], ['A', 'C'], ['B', 'C'], ['A', 'B']], 'A', 'B'), { links: [['B', 'C']], dropped: [['A', 'B']] })
  assert.deepEqual([join([['A', 'A']], 'A', 'B'), join([], 'A', 'A'), join([['A', '']], 'A', 'B')], ['invalid', 'invalid', 'invalid'])
  assert.deepEqual([join([], '', 'B'), join([], 'A', ''), join([['', 'A']], 'A', 'B')], ['invalid', 'invalid', 'invalid'])
})

const rows = ['decision', 'needs C', 'D needs it'] as const
export type RowName = typeof rows[number]
type Row = { copies: number, writes: number, verified: boolean }
export type Transfer = { rows: Record<RowName, Row>, oldLink: boolean, answered: boolean, changed: boolean, granted: boolean, source: 'open' | 'closing' | 'closed' }
export type Move = { do: 'write' | 'lands' | 'vanishes', row: RowName } | { do: 'read', row: RowName,
  full: boolean } | { do: 'remove old link' | 'close' | 'closes' | 'close is lost' | 'someone edits' | 'revoke' | 'answer' }
export type WeakerMove = 'sent is enough' | 'read shows it missing, write without a key' | 'close with an open row' | 'remove the old link first' | 'late close ignores a change' |
  'late close ignores the grant' | 'late write ignores the grant' |
  'pick an answer' | 'partial read is enough' | 'read without a grant' | 'read a changed ticket'

const empty: Row = { copies: 0, writes: 0, verified: false }
const opened: Transfer = { rows: { decision: empty, 'needs C': empty, 'D needs it': empty }, oldLink: true, answered: false, changed: false, granted: true, source: 'open' }

/** Makes one move of the transfer. Undefined means that this cannot happen now. */
export function transfer(s: Transfer, a: Move, weaker?: WeakerMove): { state: Transfer, answer: string } | undefined {
  const to = (answer: string, change: Partial<Transfer> = {}) => ({ answer, state: { ...s, ...change } })
  const row = 'row' in a ? s.rows[a.row] : empty, save = (change: Partial<Row>) => ({ rows: { ...s.rows, ['row' in a ? a.row : '']: { ...row, ...change } } })
  const stop = !s.granted ? 'denied' : s.changed ? 'stale' : undefined
  const ready = rows.every(name => s.rows[name].verified) && !s.oldLink
  switch (a.do) {
    case 'write':
      if (s.source !== 'open' || row.writes === 2) return
      if (stop) return to(stop)
      if (a.row === 'decision' && !s.answered && weaker !== 'pick an answer') return to('blocked')
      return row.verified ? to('already there') : to('sent', save({ writes: row.writes + 1, verified: weaker === 'sent is enough' }))
    case 'lands':
      if (!row.writes) return
      if (stop && !(weaker === 'late write ignores the grant' && stop === 'denied')) return to('refused', save({ writes: row.writes - 1 }))
      // A repeated item lands under the same row key.
      return to('landed', save({ writes: row.writes - 1, copies: weaker === 'read shows it missing, write without a key' && a.row === 'decision' ? row.copies + 1 : 1 }))
    case 'vanishes': return row.writes ? to('done', save({ writes: row.writes - 1 })) : undefined
    case 'read':
      if (stop && !(weaker === 'read without a grant' && stop === 'denied') && !(weaker === 'read a changed ticket' && stop === 'stale')) return to(stop)
      return !a.full && weaker !== 'partial read is enough' ? to('unknown') : row.copies || !a.full ? to('there', save({ verified: true })) : to('missing')
    case 'remove old link':
      if (!s.oldLink || s.source !== 'open') return
      if (stop) return to(stop)
      return s.rows['D needs it'].verified || weaker === 'remove the old link first' ? to('removed', { oldLink: false }) : to('unfinished')
    case 'close':
      if (s.source !== 'open') return
      if (stop) return to(stop)
      return ready || weaker === 'close with an open row' ? to('closing', { source: 'closing' }) : to('unfinished')
    case 'closes':
      if (s.source !== 'closing') return
      if ((!s.granted && weaker !== 'late close ignores the grant') || (s.changed && weaker !== 'late close ignores a change')) return to('refused', { source: 'open' })
      return to('closed', { source: 'closed' })
    case 'close is lost': return s.source === 'closing' ? to('done', { source: 'open' }) : undefined
    case 'someone edits': return s.changed || s.source === 'closed' ? undefined : to('done', { changed: true })
    case 'revoke': return s.granted ? to('done', { granted: false }) : undefined
    case 'answer': return s.answered ? undefined : to('done', { answered: true })
  }
}

const moves: Move[] = [...rows.flatMap((row): Move[] => [{ do: 'write', row }, { do: 'lands', row }, { do: 'vanishes', row }, { do: 'read', row, full: true }, { do: 'read', row, full: false }]),
  ...(['remove old link', 'close', 'closes', 'close is lost', 'someone edits', 'revoke', 'answer'] as const).map(name => ({ do: name }))]
function brokenMove(before: Transfer, a: Move, after: Transfer) {
  if (rows.some(row => after.rows[row].copies > 1)) return 'item written twice'
  if (rows.some(row => after.rows[row].copies > before.rows[row].copies) && (!before.granted || before.changed)) return 'write without permission'
  if (!after.oldLink && !after.rows['D needs it'].copies) return 'dependent waits for nothing'
  if (after.rows.decision.copies && !after.answered) return 'decision invented'
  if (rows.some(row => after.rows[row].verified && !after.rows[row].copies)) return 'false check'
  if (rows.some(row => after.rows[row].verified && !before.rows[row].verified) && (!before.granted || before.changed)) return 'check without permission'
  if (after.source === 'closed' && before.source !== 'closed') {
    if (rows.some(row => !after.rows[row].copies) || after.oldLink) return 'closed with something left'
    if (!before.granted || before.changed) return 'closed without permission'
  }
}
function exploreMoves(weaker?: WeakerMove, stopAt?: string) {
  const seen = new Set([JSON.stringify(opened)]), queue = [opened], answers = new Set<string>(), found = new Set<string>()
  const from: Record<string, string[]> = {}
  let steps = 0
  for (const before of queue) for (const move of moves) {
    if (stopAt && found.has(stopAt)) break
    const next = transfer(before, move, weaker)
    if (!next) continue
    steps++
    answers.add(move.do + ' ' + next.answer)
    const fault = brokenMove(before, move, next.state), key = JSON.stringify(next.state);
    (from[key] ??= []).push(JSON.stringify(before))
    if (fault) found.add(fault)
    else if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  // Every state from which the end can still be reached.
  const ends = new Set(queue.filter(s => s.source === 'closed').map(s => JSON.stringify(s)))
  for (const key of ends) for (const before of from[key] ?? []) ends.add(before)
  return { states: seen.size, steps, answers, found, stuck: queue.filter(s => s.granted && !s.changed && !ends.has(JSON.stringify(s))).length, ends: ends.size }
}

test('BO-08 recovery: an interrupted transfer stays open, and a second run finishes it without a double item', () => {
  const run = (path: Move[], weaker?: WeakerMove) => path.reduce((at, move) => transfer(at.state, move, weaker)!, { state: opened, answer: '' })
  const write = (row: RowName): Move => ({ do: 'write', row }), lands = (row: RowName): Move => ({ do: 'lands', row }), check = (row: RowName): Move => ({ do: 'read', row, full: true })
  const half: Move[] = [write('needs C'), lands('needs C'), check('needs C'), { do: 'answer' }, write('decision')]
  assert.deepEqual([run([...half, { do: 'close' }]).answer, run([...half, { do: 'remove old link' }]).answer], ['unfinished', 'unfinished'])
  assert.equal(run([write('decision')]).answer, 'blocked')
  // The first write was only late. The second one lands under the same key.
  const late: Move[] = [...half, check('decision'), write('decision'), lands('decision'), lands('decision')]
  assert.deepEqual([run(late).state.rows.decision.copies, run(late, 'read shows it missing, write without a key').state.rows.decision.copies], [1, 2])
  const rest: Move[] = [check('decision'), write('D needs it'), lands('D needs it'), check('D needs it'), { do: 'remove old link' }, { do: 'close' }]
  assert.equal(run([...late, ...rest, { do: 'closes' }]).answer, 'closed')
  assert.equal(run([...late, ...rest, { do: 'someone edits' }, { do: 'closes' }]).answer, 'refused')
})

test('BO-08 bounded: every order of copies, checks, late writes and endings of one transfer', () => {
  const { states, steps, answers, found, stuck, ends } = exploreMoves()
  assert.ok(stuck === 0 && ends > 0 && ends < states)
  assert.deepEqual([[...found], states, steps], [[], 4_482, 65_691])
  for (const outcome of ['write sent', 'write blocked', 'write stale', 'write denied', 'lands landed', 'lands refused', 'read there', 'read missing', 'read unknown', 'read denied', 'read stale',
    'remove old link removed', 'close closing', 'close unfinished', 'closes closed', 'closes refused'])
    assert.ok(answers.has(outcome), outcome)
})

test('BO-08 negative control: each weaker transfer loses something', () => {
  const expected: Record<WeakerMove, string> = { 'sent is enough': 'false check', 'read shows it missing, write without a key': 'item written twice',
    'close with an open row': 'closed with something left',
    'remove the old link first': 'dependent waits for nothing', 'late close ignores a change': 'closed without permission', 'late close ignores the grant': 'closed without permission',
      'late write ignores the grant': 'write without permission',
    'pick an answer': 'decision invented', 'partial read is enough': 'false check', 'read without a grant': 'check without permission', 'read a changed ticket': 'check without permission' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(exploreMoves(weaker as WeakerMove, fault).found.has(fault), weaker)
})

// One step passed its check. Later reports either show the same fault in another place, only ask for news, or are unclear.
// A second proof comes from a repair, or it was observed before the reports and is only saved late. Tickets checks the proven place itself,
// and it refuses a late proof once it knows a failure.
const letters = ['same A', 'same B', 'reminder', 'unclear'] as const
type Letter = typeof letters[number]
type Rank = 'open' | 'held' | 'ordered' | 'unknown'
type Effect = { key: string, proof: number }
type Fault = { proof: 1 | 2, late: boolean, said: Partial<Record<Letter, 1 | 2>>, rank: Rank, granted: boolean, opened: readonly Effect[], raised: readonly Effect[] }
type Event = { do: 'say', letter: Letter } | { do: 'find', letter: Letter, compared: 1 | 2 } | { do: 'repair' | 'late proof' | 'tickets check' | 'grant ends' | 'grant returns' } | { do: 'rank', to: Rank }
type WeakerFind = 'the report is the key' | 'words are enough' | 'a reminder is a failure' | 'an old report counts' | 'a hold can be passed' | 'an unknown rank is open' | 'an old grant is enough' | 'each find raises' |
  'any proof will do' | 'a late proof is taken' | 'each check has its key'
const passed: Fault = { proof: 1, late: false, said: {}, rank: 'open', granted: true, opened: [], raised: [] }

// A find can come at any time and again: the reply before it may be lost. `said` is the proof that was current when the person wrote.
function hear(s: Fault, e: Event, weaker?: WeakerFind): Fault | undefined {
  if (e.do === 'say') return s.said[e.letter] ? undefined : { ...s, said: { ...s.said, [e.letter]: s.proof } }
  if (e.do === 'repair') return s.proof === 1 && s.opened.length ? { ...s, proof: 2 } : undefined
  if (e.do === 'late proof') return s.proof === 1 ? !s.opened.length || weaker === 'a late proof is taken' ? { ...s, proof: 2, late: true } : s : undefined
  if (e.do === 'rank') return s.rank === e.to ? undefined : { ...s, rank: e.to }
  if (e.do === 'grant ends' || e.do === 'grant returns') return s.granted === (e.do === 'grant returns') ? undefined : { ...s, granted: !s.granted }
  if (!s.granted && weaker !== 'an old grant is enough') return s
  let key = String(s.proof)
  if (e.do === 'find') {
    const { letter, compared } = e, said = s.said[letter]
    const match = letter.startsWith('same') || (letter === 'unclear' && weaker === 'words are enough') || (letter === 'reminder' && weaker === 'a reminder is a failure')
    if (!said || !match || (compared !== s.proof && weaker !== 'any proof will do') || (said !== s.proof && !s.late && weaker !== 'an old report counts')) return s
    if (weaker === 'the report is the key') key += letter
  } else if (weaker === 'each check has its key') key += 'tickets'
  const free = s.rank === 'open' || weaker === 'a hold can be passed' || (s.rank === 'unknown' && weaker === 'an unknown rank is open')
  const add = (list: readonly Effect[], again = false) => list.some(effect => effect.key === key) && !again ? list : [...list, { key, proof: s.proof }]
  return { ...s, opened: add(s.opened), raised: free ? add(s.raised, weaker === 'each find raises') : s.raised }
}

// Written from the promises. It only compares what the owners saved before and after one event. A total would hide a second raise of one proof behind a held one.
const twice = (list: readonly Effect[]) => new Set(list.map(({ proof }) => proof)).size < list.length
function wrongEffect(before: Fault, e: Event, after: Fault) {
  const raised = after.raised.length > before.raised.length
  if (after.opened.length === before.opened.length && !raised) return
  if (e.do !== 'find' && e.do !== 'tickets check') return 'effect without a decision'
  if (!before.granted) return 'effect without a right'
  if (e.do === 'find') {
    if (e.letter === 'reminder' || e.letter === 'unclear') return 'no confirmed failure'
    if (e.compared !== before.proof) return 'proof was not compared'
    if (before.said[e.letter] !== before.proof && !before.late) return 'settled fault opened'
  }
  if (before.late && after.opened.length > 1) return 'one fault opened for two proofs'
  if (raised && before.rank !== 'open') return 'rank overruled'
  if (twice(after.opened)) return 'opened twice'
  if (twice(after.raised)) return 'raised twice'
}

const events: Event[] = [...letters.flatMap((letter): Event[] => [{ do: 'say', letter }, { do: 'find', letter, compared: 1 }, { do: 'find', letter, compared: 2 }]), { do: 'repair' }, { do: 'late proof' }, { do: 'tickets check' },
  { do: 'grant ends' }, { do: 'grant returns' }, ...(['open', 'held', 'ordered', 'unknown'] as const).map((to): Event => ({ do: 'rank', to }))]
function exploreRepeats(weaker?: WeakerFind, stopAt?: string) {
  /** One text for one state, also for the first one. */
  const name = (state: Fault) => JSON.stringify({ ...state, said: letters.map(letter => state.said[letter] ?? 0) })
  const seen = new Set([name(passed)]), queue = [passed], found = new Set<string>()
  let steps = 0, both = 0
  for (const state of queue) for (const event of events) {
    const next = hear(state, event, weaker)
    if (!next) continue
    steps++
    const fault = wrongEffect(state, event, next)
    if (fault) found.add(fault)
    if (stopAt && fault === stopAt) return { found, steps, both, states: seen.size }
    if (fault) continue
    const id = name(next)
    if (seen.has(id)) continue
    seen.add(id)
    queue.push(next)
    if (next.opened.length === 2 && next.raised.length === 2) both++
  }
  return { found, steps, both, states: seen.size }
}

/** Follow one order of events by hand. Each row has the number of openings and raises after it. */
function follow(rows: [Event, number, number][], weaker?: WeakerFind) {
  let state = passed, fault: string | undefined
  for (const [event, opened, raised] of rows) {
    const next = hear(state, event, weaker)!
    fault = wrongEffect(state, event, next)
    state = next
    assert.deepEqual([state.opened.length, state.raised.length], [opened, raised], JSON.stringify(event))
  }
  return fault
}
const says = (letter: Letter): Event => ({ do: 'say', letter }), finds = (letter: Letter, compared: 1 | 2 = 1): Event => ({ do: 'find', letter, compared }), rank = (to: Rank): Event => ({ do: 'rank', to })

test('BO-08 repeat: a second report and a lost reply open once, a hold keeps the rank, and a new proof can fail again', () => {
  follow([[says('same A'), 0, 0], [rank('held'), 0, 0], [finds('same A'), 1, 0], [finds('same A'), 1, 0], [rank('open'), 1, 0], [finds('same A'), 1, 1], [{ do: 'tickets check' }, 1, 1],
    [{ do: 'repair' }, 1, 1], [finds('same A'), 1, 1], [finds('same A', 2), 1, 1], [says('same B'), 1, 1], [finds('same B', 2), 2, 2], [{ do: 'tickets check' }, 2, 2]])
  // The reply is lost, and a proof from before the report is saved before the retry. Another person reports the same fault. Only the repair allows a second one.
  const late: [Event, number, number][] = [[says('same A'), 0, 0], [finds('same A'), 1, 1], [{ do: 'late proof' }, 1, 1], [finds('same A'), 1, 1], [says('same B'), 1, 1]]
  follow([...late, [finds('same B'), 1, 1], [{ do: 'repair' }, 1, 1], [finds('same B', 2), 1, 1], [{ do: 'tickets check' }, 2, 2]])
  assert.equal(follow([...late, [finds('same B', 2), 2, 2]], 'a late proof is taken'), 'one fault opened for two proofs')
})

test('BO-08 repeat: one raise too many is seen for its proof, also if another proof was held', () => {
  const rows: [Event, number, number][] = [[says('same A'), 0, 0], [rank('held'), 0, 0], [finds('same A'), 1, 0], [{ do: 'repair' }, 1, 0], [rank('open'), 1, 0], [says('same B'), 1, 0], [finds('same B', 2), 2, 1]]
  assert.equal(follow([...rows, [finds('same B', 2), 2, 1]]), undefined)
  // Two raises for two proofs in total, and both are for the second one.
  assert.equal(follow([...rows, [finds('same B', 2), 2, 2]], 'each find raises'), 'raised twice')
})

test('BO-08 bounded: every order of two repeats, a reminder, an unclear report, a second proof, the check of Tickets, ranks and grants', () => {
  const { found, both, states, steps } = exploreRepeats()
  assert.deepEqual([...found], [])
  assert.ok(both > 0)
  assert.deepEqual([states, steps], [6_216, 89_992])
})

test('BO-08 negative control: each weaker repeat breaks its promise', () => {
  const expected: Record<WeakerFind, string> = { 'the report is the key': 'opened twice', 'words are enough': 'no confirmed failure', 'a reminder is a failure': 'no confirmed failure', 'an old report counts': 'settled fault opened',
    'a hold can be passed': 'rank overruled', 'an unknown rank is open': 'rank overruled', 'an old grant is enough': 'effect without a right', 'each find raises': 'raised twice',
    'any proof will do': 'proof was not compared', 'a late proof is taken': 'one fault opened for two proofs', 'each check has its key': 'opened twice' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(exploreRepeats(weaker as WeakerFind, fault).found.has(fault), weaker)
})

type Loss = 'withdraw' | 'dispute' | 'reopen' | 'unreadable' | 'revoked'
type BeforeClaim = { released: boolean, disputed: boolean, generation: number, visible: boolean, grant: number }

function decisionAtReservation(facts: BeforeClaim, ignore?: Loss) {
  return (facts.released || ignore === 'withdraw') && (!facts.disputed || ignore === 'dispute') &&
    (facts.generation === 1 || ignore === 'reopen') && (facts.visible || ignore === 'unreadable') &&
    (facts.grant === 1 || ignore === 'revoked')
}

test('BO-08 · a prior confirmation cannot outlive the relevant facts at reservation', () => {
  const losses: Loss[] = ['withdraw', 'dispute', 'reopen', 'unreadable', 'revoked']
  const caught = new Set<Loss>()
  let checked = 0
  // The oracle follows which steps are invalidated. Events after the reservation do not undo it.
  for (const first of [...losses, 'other step' as const]) for (const second of [...losses, 'other step' as const]) {
    for (const at of [0, 1, 2]) {
      const events = [first, second].slice(0, at)
      const shared = events.some(event => event === 'withdraw' || event === 'revoked' || event === 'unreadable')
      for (const step of [0, 1]) {
        const facts = { released: true, disputed: false, generation: 1, visible: true, grant: 1 }
        for (const event of events) {
          if (event === 'withdraw') facts.released = false
          if (event === 'revoked') facts.grant++
          if (event === 'unreadable') facts.visible = false
          if (event === 'dispute' && !step) facts.disputed = true
          if (event === 'reopen' && !step) facts.generation++
          if (event === 'other step' && step) facts.disputed = true
        }
        const local = step ? events.includes('other step') : events.some(e => e === 'dispute' || e === 'reopen')
        assert.equal(decisionAtReservation(facts), !shared && !local)
        for (const fault of losses) if (decisionAtReservation(facts, fault) && (local || shared)) caught.add(fault)
        checked++
      }
    }
  }
  assert.deepEqual([checked, caught.size], [216, losses.length])
})
