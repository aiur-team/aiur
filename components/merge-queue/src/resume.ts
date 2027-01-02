import { isDeepStrictEqual as same } from 'node:util'
import { enqueueReviewed, type ProtectedQueue, type QueueJournal, type ReviewRequest } from './enqueue.ts'
import { confirmLanding, laterHeads, observedHeads, readChain, reordered, type LandingRead, type Submission } from './observe-landing.ts'

type Observation = QueueJournal extends Map<string, infer Row> ? Row : never
type Queued = Extract<Observation, { kind: 'queued' }>
type Resolution = ReturnType<typeof confirmLanding>
type Departure = Extract<Resolution, { kind: 'left' }>
type Claim = { commit: string, keys: readonly string[], members: Submission['members'] }
type Association = { commit: string, members: Submission['members'] }
type Against = { commit: string, result: string }
type Order = readonly string[] // Queue entries
type Contest = { claims: readonly Claim[], associatedAt?: string, reserved?: Submission['members'], orders?: readonly Order[], results?: readonly Against[], after?: string }
type Operation = {
  request: ReviewRequest, observation: Observation, settlement?: Resolution, associatedAt?: string
  associated?: readonly Association[] // Each commit that names this work, and the members that it names. Older records have only `associatedAt`.
  claims?: readonly Claim[] // Every landing reported for this key, and any reported to it for a request that is not known to be queued. Nothing inferred.
  orders?: readonly Order[] // Every order reported for a group that landed as one commit per pull request and holds this entry.
  results?: readonly Against[] // Every check reported against a commit of this member. Nothing here tells a rerun from a disagreement.
  departure?: Departure // A verified exit that awaits the end of its pass, or that contradicts a reported landing.
  passed?: true // A pass has finished since `departure` was saved. Older records lack this until their next finished pass.
}

/** Keep every original admission and its resolution together, including departed entries. */
export type QueueRecord = { operations: Map<string, Operation> }

/** Share one trusted record across observers and writers for a target. Serialize and persist before returning. */
export type QueueStore = { transact<T>(decide: (saved: QueueRecord) => T): T }

/** Supply current authenticated history and membership for the original submission. A missing read settles nothing. */
export type QueueHost = Pick<ProtectedQueue, 'provider' | 'atomic' | 'enqueue' | 'lookup'> & {
  landing(submission: Submission): Promise<LandingRead | undefined>
}

/**
 * A verified departure identifies one follow-up. Only a complete landing resolves every member.
 * `contested` gives no credit, even where `contest.receipt` was reported earlier. Its evidence needs a person,
 * who also checks what already used that receipt. The pull requests stay reserved.
 * `contest.associatedAt` is a commit that names this work without landing evidence, the first one in name order. `contest.claims` can then be
 * empty. Once a pass has finished after the exit, only the members in `contest.reserved` stay reserved. Without that field all do.
 * `contest.orders` has the orders that contradict each other for a group with one commit per pull request,
 * and `contest.after` names an earlier member of it that is in doubt.
 * `check` is the result for the own commit of a member of such a group, also if it failed. It is no credit.
 * `check.after` is the earlier member that it waits for. `contest.results` has each check reported against a commit that another report proves.
 */
export type QueueLine = {
  key: string, members: Submission['members'], entry?: string
  state: Awaited<ReturnType<typeof enqueueReviewed>>['kind'] | Resolution['kind'] | 'contested'
  commit?: string, check?: Resolution['check'], reason?: string, followUp?: Departure['followUp']
  contest?: Contest & { receipt?: 'landed' | 'partial' | 'left', exit?: Departure['followUp'] }
}

function submission({ intent, entry }: Pick<Queued, 'intent'> & { entry?: string }): Submission {
  const { action, key, provider, generation, repo, branch, base, policyRev, authorityRef, proofRefs, method, members } = intent
  return { action, key, provider, entry, generation, repo, branch, base, policyRev, authorityRef, proofRefs, method, members }
}

function resolution({ observation, settlement }: Operation) {
  if (settlement && observation.kind === 'queued' && same(settlement.request, submission(observation))) return settlement
}

function settled(operation: Operation) {
  const kind = resolution(operation)?.kind
  return kind === 'landed' || kind === 'left'
}

const targetOf = ({ repo, branch }: { repo: string, branch: string }) => JSON.stringify([repo, branch])

// Records from before claims were kept have only their receipt. It cannot tell whether two of them shared a batch.
// So its claim is inferred each time and never saved. A report for the same work takes its place.
function inferred(key: string, row: Operation): Claim | undefined {
  const receipt = resolution(row)
  if (!receipt || !('commit' in receipt)) return
  const { commit, verifiedMembers: members } = receipt
  if (!row.claims?.some(claim => claim.commit === commit && claim.keys.includes(key) && members.every(m => claim.members.some(a => same(a, m)))))
    return { commit, keys: [key], members }
}

function claimsOf(key: string, row: Operation): readonly Claim[] {
  const claim = inferred(key, row)
  return [...claim ? [claim] : [], ...row.claims ?? []]
}

// An older record does not say which members a commit names, so it names them all. It kept an integration commit only in its uncertain result.
function associationsOf(row: Operation): readonly Association[] {
  const { members } = row.observation.intent, result = resolution(row)
  const saved = row.associated ?? (row.associatedAt ? [{ commit: row.associatedAt, members }] : [])
  if (result?.kind !== 'uncertain' || !result.observed || result.observed.members.length) return saved
  const carried = { commit: result.observed.commit, members }
  return saved.some(old => same(old, carried)) ? saved : [...saved, carried]
}

/**
 * Find each commit that names this work although nothing accounts for it. After an exit, another admission of the same heads on the same base can,
 * unless it left too or any report says that it landed as another commit.
 */
function unexplained(operations: QueueRecord['operations'], row: Operation) {
  const { intent } = row.observation
  const seen = associationsOf(row).toSorted((a, b) => a.commit < b.commit ? -1 : 1)
  if (!seen.length || resolution(row)?.kind !== 'left') return seen
  const others = [...operations.values()].filter(other => other.observation.kind !== 'refused' && !other.departure &&
    resolution(other)?.kind !== 'left' && targetOf(other.observation.intent) === targetOf(intent) && other.observation.intent.base === intent.base)
  return seen.filter(({ commit, members }) => !members.every(m => others.some(other => other.observation.intent.members.some(a => same(a, m)) &&
    claimsOf(other.observation.intent.key, other).every(claim => claim.commit === commit))))
}

// Two reports of opposite order put every member of both in doubt, also one that already has its receipt.
function disputes(operations: QueueRecord['operations']) {
  const found = new Map<string, Order[]>()
  const rows = [...operations].flatMap(([key, { observation, orders = [] }]) =>
    observation.kind === 'queued' ? [{ key, entry: observation.entry, orders, at: targetOf(observation.intent) + observation.intent.provider }] : [])
  for (const { key, entry, at } of rows) {
    const known = rows.filter(row => row.at === at).flatMap(row => row.orders)
    const clash = known.filter((a, i) => known.findIndex(b => same(a, b)) === i && known.some(b => reordered(a, b) && (a.includes(entry) || b.includes(entry))))
    if (clash.length) found.set(key, clash.sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  }
  return found
}

/**
 * Derive every contradiction from the saved claims, so the order in which they arrived cannot matter.
 * Uses the record only. A finished landing is never read from the host again.
 */
function contests(operations: QueueRecord['operations']) {
  // `known` marks a single report that says no more than the receipt of its work does. That one still fits a batch with other old receipts.
  // Beside another claim it does not count: an older version saved what the receipt implies there, held the work, and left nothing to tell the two apart.
  const commits = new Map<string, { claim: Claim, reported: boolean, known: boolean }[]>()
  const at = (row: Operation, commit: string) => targetOf(row.observation.intent) + commit
  for (const [key, row] of operations) for (const claim of claimsOf(key, row)) {
    const id = at(row, claim.commit), claims = commits.get(id) ?? []
    claims.push({ claim, reported: !!row.claims?.includes(claim), known: row.claims?.length === 1 && same(claim.keys, [key]) && claim.members.every(m => resolution(row)?.verifiedMembers.some(a => same(a, m))) })
    commits.set(id, claims)
  }
  const found = new Map<string, Contest>()
  for (const [key, row] of operations) {
    const own = claimsOf(key, row).filter(claim => claim.keys.includes(key))
    const exited = row.departure || resolution(row)?.kind === 'left', names = unexplained(operations, row)
    const associatedAt = names[0]?.commit
    if (!own.length) {
      const reserved = row.observation.intent.members.filter(m => names.some(({ members }) => members.some(a => same(a, m))))
      // As for any exit, nothing is free before a pass has finished. A read that is still open can name the other members.
      if (exited && associatedAt) found.set(key, { claims: [], associatedAt, ...((settled(row) || row.passed) && { reserved }) })
      continue
    }
    const places = [...new Set(own.map(claim => claim.commit))], direct = own.some(claim => row.claims?.includes(claim))
    const shared = places.flatMap(commit => commits.get(at(row, commit))!)
    // Receipts from before claims were kept may share a batch. Only a report can be a rival: one that says more than the receipt of its work does,
    // or any one beside a report for this work. The last step below then doubts every claim for that commit.
    // One claim for this work has to name every request of the others. Reports of overlapping groups never add up to one of the whole group.
    const rivals = shared.filter(({ reported, known }) => reported && (!known || direct))
    const rival = !own.some(mine => rivals.every(({ claim }) => claim.keys.every(key => mine.keys.includes(key))))
    const parts = own.filter(claim => claim.keys.length === 1)
    const split = !parts.some(claim => same(claim.members, row.observation.intent.members)) &&
      parts.some(claim => !same(claim.members, parts[0].members))
    if (rival || split || places.length > 1 || exited) {
      const evidence = shared.map(({ claim }) => claim)
      const claims = evidence.filter((claim, i) => evidence.findIndex(other => same(other, claim)) === i)
        .sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)
      found.set(key, { claims, ...(associatedAt && !places.includes(associatedAt) && { associatedAt }) })
    }
  }
  // A group lands together. Doubt about one admission is doubt about the others.
  for (const { claims } of [...found.values()]) for (const claim of claims) for (const key of claim.keys) {
    const row = operations.get(key)
    if (row && !found.has(key) && claimsOf(key, row).some(own => same(own, claim))) found.set(key, { claims })
  }
  // In a group with one commit per pull request, a second commit or a check against the proven one disputes that member, also beside its receipt.
  for (const [key, row] of operations) {
    const own = row.orders ? claimsOf(key, row).filter(claim => claim.keys.includes(key)) : []
    if (!own.length) continue
    const other = associationsOf(row).map(({ commit }) => commit).sort().find(commit => !own.some(claim => claim.commit === commit))
    const results = row.results?.filter(({ commit }) => own.some(claim => claim.commit === commit)) ?? []
    if (other || results.length)
      found.set(key, { ...(found.get(key) ?? { claims: own }), ...(other && { associatedAt: other }), ...(results.length && { results }) })
  }
  for (const [key, orders] of disputes(operations))
    found.set(key, { ...(found.get(key) ?? { claims: claimsOf(key, operations.get(key)!) }), orders })
  // Each commit of such a group contains all before it. So doubt about one member reaches every later one, and no earlier one.
  const doubted = new Map(found)
  for (const [key, { observation, orders = [] }] of operations) {
    if (observation.kind !== 'queued' || found.has(key)) continue
    const before = orders.flatMap(order => order.slice(0, order.indexOf(observation.entry)))
    const after = [...doubted.keys()].find(other => {
      const earlier = operations.get(other)!.observation
      return earlier.kind === 'queued' && before.includes(earlier.entry) && targetOf(earlier.intent) === targetOf(observation.intent) &&
        earlier.intent.provider === observation.intent.provider
    })
    if (after !== undefined) found.set(key, { claims: claimsOf(key, operations.get(key)!), after })
  }
  return found
}

// Reuse admission's reservation rules. A final entry frees the target but never frees its own key.
function writer(store: QueueStore, host: QueueHost, request: ReviewRequest, recovering = false): ProtectedQueue {
  const { key } = request
  return {
    provider: host.provider, atomic: host.atomic,
    enqueue: host.enqueue?.bind(host), lookup: host.lookup?.bind(host),
    transact: decide => store.transact(({ operations }) => {
      const existing = operations.get(key)
      if (recovering && !existing) throw new Error('Original reservation unavailable')
      const journal: QueueJournal = new Map()
      if (existing) journal.set(key, existing.observation)
      else {
        // A final entry has left the writer. A contest still reserves its own pull requests and nothing else.
        const contested = contests(operations)
        const repeats = (members: Submission['members']) => members.some(m => request.admission.members.some(next => next.pr === m.pr))
        for (const [id, row] of operations) {
          const contest = contested.get(id)
          // Here the exit is proved without landing evidence, so only the members that a commit names are in doubt.
          const final = settled(row) || contest?.reserved
          if (!final || (contest && repeats(contest.reserved ?? row.observation.intent.members))) journal.set(id, row.observation)
        }
      }
      const result = decide(journal)
      const observation = journal.get(key)
      if (observation && observation !== existing?.observation && !(existing?.associatedAt && observation.kind === 'refused'))
        operations.set(key, { ...(existing ?? { request }), observation })
      return result
    }),
  }
}

// A group read may have waited behind another observer. Check every saved approval under the same lock.
function savedGroup(operations: QueueRecord['operations'], original: Submission, admissions: readonly Submission[]) {
  const group = new Map<string, Operation>()
  for (const item of admissions) {
    const sibling = operations.get(item?.key)
    if (!sibling || sibling.observation.kind !== 'queued' || !same(submission(sibling.observation), item) ||
        group.has(item.key) || item.provider !== original.provider || item.generation !== original.generation ||
        item.repo !== original.repo || item.branch !== original.branch || item.base !== original.base) return
    group.set(item.key, sibling)
  }
  if (group.has(original.key)) return group
}

// Each commit of a chain belongs to one member. Doubt about one holds it and all after it. Those before it keep their own credit.
function settleChain(operations: QueueRecord['operations'], read: LandingRead, steps: NonNullable<ReturnType<typeof readChain>>['steps'],
  contested: ReadonlyMap<string, Contest>) {
  let after: string | undefined
  for (const { request, check } of steps) {
    const row = operations.get(request.key)
    const prior = row && row.observation.kind === 'queued' && same(submission(row.observation), request) ? resolution(row) : 'unknown'
    if (!row || prior === 'unknown') {
      after ??= request.key
      continue
    }
    // A saved exit stays. A landing of the same work contests it.
    const result = confirmLanding(request, read, prior)
    const proven = !contested.has(request.key) && result.kind === 'landed' && result.commit === check.commit
    if (proven && !after) row.settlement = result
    else if (!prior || prior.kind === 'uncertain') {
      const shown = { ...check, ...(after && { after }) }
      row.settlement = result.kind === 'uncertain' ? { ...result, check: shown } : { kind: 'uncertain', request, target: request.branch,
        verifiedMembers: [], unresolved: request.members, check: shown, ...(check.commit && { observed: { commit: check.commit, members: request.members } }) }
    }
    if (!proven) after ??= request.key
  }
}

function settleGroup(operations: QueueRecord['operations'], original: Submission, read: LandingRead, admissions: readonly Submission[]) {
  const group = savedGroup(operations, original, admissions)
  if (!group) return
  const current = group.get(original.key)!

  // The host can retain group metadata on a departure. Its receipt covers only the named entry.
  if (read.exit) {
    const result = confirmLanding(original, read, resolution(current))
    if (result.kind === 'left') {
      if (!current.associatedAt) current.settlement = result
      return
    }
  }

  const updates = new Map<Operation, Resolution>()
  for (const item of admissions) {
    const sibling = group.get(item.key)!
    const prior = resolution(sibling)
    if (prior?.kind === 'left') return
    const result = confirmLanding(item, read, prior)
    if (result.kind !== 'landed' || result.commit !== read.history?.path?.[0]?.commit) return
    updates.set(sibling, result)
  }
  for (const [row, result] of updates) row.settlement = result
}

// A PR may already appear on the target before its enqueue receipt arrives. Preserve that fact across lookup.
function rememberMembership(operations: QueueRecord['operations'], original: Submission, read: LandingRead) {
  for (const seen of [observedHeads(original, read), ...laterHeads(original, read)]) if (seen) rememberHeads(operations, original, read, seen)
}

function rememberHeads(operations: QueueRecord['operations'], original: Submission, read: LandingRead, seen: Association) {
  for (const row of operations.values()) {
    const { intent, kind } = row.observation
    if (kind === 'refused' || (!row.orders && resolution(row)?.kind === 'landed')) continue
    if (intent.provider !== original.provider || intent.generation !== original.generation ||
        intent.repo !== original.repo || intent.branch !== original.branch || intent.base !== original.base) continue
    // An integration commit names only its own change, but it carries every member of its request. The reply with the entry can still be missing.
    const entry = 'entry' in row.observation ? row.observation.entry : undefined
    const carried = read.mappings.filter(Boolean).some(({ test, association }) => test?.route?.kind === 'integration' &&
      association?.commit === seen.commit && targetOf(association) === targetOf(intent) && association.base === intent.base &&
      same(association.members, [test.route.change]) && same(test.request, submission({ intent, entry: entry ?? test.request?.entry })))
    const members = intent.members.filter(a => carried || seen.members.some(b => same(a, b)))
    if (!members.length) continue
    const saved = associationsOf(row)
    row.associatedAt ??= seen.commit
    if (!saved.some(old => same(old, { commit: seen.commit, members }))) row.associated = [...saved, { commit: seen.commit, members }]
  }
}

type Seen = { original: Submission, observation: Queued, read: LandingRead }

async function look(host: QueueHost, observation: Queued): Promise<Seen | undefined> {
  const original = submission(observation)
  try {
    const read = structuredClone(await host.landing(structuredClone(original)))
    if (read) return { original, observation, read }
  } catch {
    // A missing read settles nothing.
  }
}

// List each landing that one read would support, whoever asked for it. Every admission of a joined group shares one claim.
function landingClaims(original: Submission, read: LandingRead) {
  const { history, mappings, admissions } = read, chain = readChain(original, read)
  const claims: { admissions: readonly Submission[], commit: string, members: Submission['members'] }[] = []
  function add(named: readonly Submission[], rows: LandingRead['mappings']) {
    const result = confirmLanding(named[0], { history, mappings: rows, ...(named.length > 1 && { admissions: named }) })
    if ('commit' in result)
      claims.push({ commit: result.commit, admissions: named, members: named.length > 1 ? named.flatMap(a => a.members) : result.verifiedMembers })
  }
  if (!Array.isArray(mappings)) return claims
  for (const { request, check, proven } of chain?.steps ?? [])
    if (proven && check.commit) claims.push({ commit: check.commit, admissions: [request], members: request.members })
  for (const row of mappings) if (row?.test?.request) add([row.test.request], [row])
  if (Array.isArray(admissions) && admissions.length > 1 && admissions.every(a => Array.isArray(a?.members))) {
    const members = admissions.flatMap(a => a.members)
    add(admissions, mappings.filter(row => same(row?.test?.members, members)))
  }
  return claims
}

// Save a claim with each exact admission it names. While one is missing or awaits its reply, the reader keeps the claim too.
function rememberClaims(operations: QueueRecord['operations'], original: Submission, read: LandingRead) {
  for (const { commit, admissions, members } of landingClaims(original, read)) {
    const keys = admissions.map(a => a.key)
    const queued = admissions.flatMap(a => {
      const observation = operations.get(a.key)?.observation
      return observation?.kind === 'queued' ? [{ key: a.key, exact: same(submission(observation), a) }] : []
    })
    // Evidence for a changed admission belongs to nobody here.
    if (queued.some(({ exact }) => !exact)) continue
    const holders = new Set(queued.map(({ key }) => key))
    if (queued.length < keys.length) holders.add(original.key)
    for (const key of holders) {
      const row = operations.get(key)!, claim = { commit, keys, members }, saved = row.claims ?? []
      if (!saved.some(old => same(old, claim))) row.claims = [...saved, claim]
    }
  }
}

// Keep what the report says about the group itself: its order, and each check against a commit, also for a member that already has its receipt.
function rememberChain(operations: QueueRecord['operations'], original: Submission, read: LandingRead) {
  const chain = readChain(original, read)
  for (const order of chain?.orders ?? []) for (const row of operations.values()) {
    const { observation, orders = [] } = row
    if (observation.kind !== 'queued' || !order.includes(observation.entry) || observation.intent.provider !== original.provider ||
      targetOf(observation.intent) !== targetOf(original) || orders.some(old => same(old, order))) continue
    row.orders = [...orders, order]
  }
  for (const { request, commit, result } of chain?.against ?? []) {
    const row = operations.get(request.key), fact = { commit, result }
    // As for its names, a finished landing outside such a group is not reopened.
    if (row?.observation.kind === 'queued' && (row.orders || resolution(row)?.kind !== 'landed') && same(submission(row.observation), request) && !row.results?.some(old => same(old, fact)))
      row.results = [...row.results ?? [], fact]
  }
}

// An exit does not disprove an association or a partial result. Keep the request reserved until its owner has looked.
function mayLeave(row: Operation) {
  const saved = resolution(row)
  return !row.associatedAt && (!saved || (saved.kind === 'uncertain' && !saved.observed))
}

// Keep a verified exit apart from its outcome. It grants no follow-up and frees nothing before its pass is complete.
function rememberExit(operations: QueueRecord['operations'], row: Operation, { original, read }: Seen) {
  const { admissions } = read
  if (row.departure || resolution(row)?.kind === 'left') return
  if (admissions !== undefined && !(Array.isArray(admissions) && (admissions.length > 1
    ? savedGroup(operations, original, admissions) : admissions.every(a => same(a, original))))) return
  const result = confirmLanding(original, read)
  if (result.kind === 'left') row.departure = result
}

function credit(operations: QueueRecord['operations'], current: Operation, { original, read }: Seen, contested: ReadonlyMap<string, Contest>) {
  const { admissions } = read, chain = readChain(original, read)
  // Its reader can be in doubt while an earlier member is not.
  if (chain?.steps.length) return settleChain(operations, read, chain.steps, contested)
  if (contested.has(original.key)) return
  if (admissions !== undefined) {
    if (!Array.isArray(admissions)) return
    if (admissions.length > 1) return settleGroup(operations, original, read, admissions)
    if (admissions.length === 1 && !same(admissions[0], original)) return
  }
  const result = confirmLanding(original, read, resolution(current))
  if (result.kind !== 'left' || !current.associatedAt) current.settlement = result
}

function unchanged(operations: QueueRecord['operations'], { original, observation }: Seen) {
  const row = operations.get(original.key)
  if (row && same(row.observation, observation)) return row
}

// Save each report as it arrives. A later read that hangs cannot lose it.
function remember(store: QueueStore, item: Seen) {
  store.transact(({ operations }) => {
    const row = unchanged(operations, item)
    if (!row) return
    rememberClaims(operations, item.original, item.read)
    rememberMembership(operations, item.original, item.read)
    rememberChain(operations, item.original, item.read)
    rememberExit(operations, row, item)
  })
}

// Decide only after every read has reported. Otherwise the first read would win.
function settle(store: QueueStore, provider: string, seen: readonly Seen[]) {
  store.transact(({ operations }) => {
    const current = seen.flatMap(item => {
      const row = unchanged(operations, item)
      return row ? [{ item, row }] : []
    })
    // An earlier pass may have stopped after it saved an exit.
    for (const row of operations.values()) {
      if (!row.departure || row.observation.intent.provider !== provider) continue
      if (mayLeave(row)) {
        row.settlement = row.departure
        delete row.departure
      } else row.passed = true
    }
    const contested = contests(operations)
    for (const { item, row } of current)
      if (!settled(row)) credit(operations, row, item, contested)
  })
}

function line(key: string, row: Operation, contest?: Contest): QueueLine {
  const { observation } = row, result = resolution(row)
  const { kind: state, intent: { members } } = observation
  const identity = { key, members, ...('entry' in observation && { entry: observation.entry }), ...(result?.check && { check: result.check }) }
  if (contest) {
    const exit = result?.kind === 'left' ? result.followUp : row.departure?.followUp
    return { ...identity, state: 'contested', contest: { ...contest,
      ...(result && result.kind !== 'uncertain' && { receipt: result.kind }), ...(exit && { exit }) } }
  }
  if (!result || result.kind === 'uncertain') return { ...identity, state }
  if (result.kind === 'left') return { ...identity, state: 'left', followUp: result.followUp }
  return { ...identity, state: result.kind, commit: result.commit }
}

/**
 * Recover original submissions by lookup and reconcile their target history before any new admissions.
 * @param next - Explicit requests with current approval and checks. Pass an empty list to observe only.
 * The host must bound each read. One that never returns keeps this pass from crediting or sending anything.
 * @returns Saved outcomes and any unsent requests. An exit never closes or resubmits a pull request.
 */
export async function resumeQueue(store: QueueStore, host: QueueHost, next: readonly ReviewRequest[]): Promise<QueueLine[]> {
  const requests = structuredClone(next)
  const known = store.transact(({ operations }) => structuredClone([...operations]))
  const seen: Seen[] = []
  for (const [, row] of known) {
    if (settled(row) || row.observation.kind === 'refused' || row.observation.intent.provider !== host.provider) continue
    const observation = row.observation.kind === 'queued' ? row.observation
      : await enqueueReviewed(row.request, writer(store, host, row.request, true))
    const read = observation.kind === 'queued' && await look(host, observation)
    if (!read) continue
    remember(store, read)
    seen.push(read)
  }
  if (seen.length || known.some(([, row]) => row.departure && !settled(row))) settle(store, host.provider, seen)
  const refused: QueueLine[] = []
  for (const request of requests) {
    const answer = await enqueueReviewed(request, writer(store, host, request))
    if (!('intent' in answer)) {
      const members = request.admission.members.map(({ pr, head }) => ({ pr, head }))
      refused.push({ key: request.key, members, state: answer.kind, reason: answer.reason })
    }
  }
  const saved = store.transact(({ operations }) => {
    const contested = contests(operations)
    return structuredClone([...operations].map(([key, row]) => line(key, row, contested.get(key))))
  })
  return [...saved, ...refused]
}
