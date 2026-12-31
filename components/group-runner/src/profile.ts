import { createHash } from 'node:crypto'
import { copyBinding } from './identity.ts'
import { isDeepStrictEqual } from 'node:util'
import { findGuide } from '../../group-discovery/catalog.ts'
import { planSkills, type Entry as Skill } from '../../group-skills/manifest.ts'
import { checkReceiver, preflight, undeclared } from './checks.ts'
import { identified, openSession, retireSession, type Binding, type Guide, type Provider, type Run, type Store } from './session.ts'

/**
 * The lead's immutable, authorized assignment for one step. The revision pins the
 * effective policy. Resolve precedence before delivery. Repeated text keeps its
 * first position and every winning source.
 * Pins cover exactly these roots and their required descendants, obtained from
 * a trusted snapshot independently of the observed installation manifest.
 */
export type WorkerProfile = {
  project: string
  revision: string
  checkout: string
  role: string
  step: string
  blocks: readonly (Guide & { origin: string })[]
  guides: readonly { origin: string, query: string, operation: string, major: number, id: string }[]
  pins: readonly Skill[]
  requiredTools: readonly string[]
}

/**
 * Supply current authority, catalog and files separately from the ticket and trusted pins.
 * The caller sets run.tools.permitted to the effective ceiling for this assignment.
 * Required tools cannot broaden it. Authorize optional context outside the skill manifest. Each loader
 * checks live access. The include list can request this context but cannot select skills.
 */
export type ProfiledTurn = {
  project: string
  profile: WorkerProfile | null
  run: Omit<Run, 'required'> & { required?: never }
  directory: Omit<Parameters<typeof findGuide>[0], 'query' | 'operation'>
  skills: Omit<Parameters<typeof planSkills>[0], 'selected' | 'requireAll'>
  ticket: string
  include?: readonly string[]
}

type Source = { digest: string, origin: string, path?: string, owner?: string }

const unsupported = (reason: string) => ({ kind: 'unsupported', unmet: [reason] }) as const

function requiredFields({ id, action, directory = false, userOnly = false, clients, path, sha256, required = [] }: Skill) {
  const children = required.map(ref => JSON.stringify([ref.id, ref.sha256])).sort()
  return { id, action, directory, userOnly, clients: [...clients].sort(), path, sha256, children }
}

function checkPins(pins: readonly Skill[], manifest: readonly Skill[]) {
  for (const pin of pins) {
    const matches = manifest.filter(row => row.id === pin.id || (pin.action && row.action === pin.action))
    if (matches.length !== 1 || !isDeepStrictEqual(requiredFields(matches[0]), requiredFields(pin)))
      return 'manifest ' + pin.id
    // An automatically selected root is not an explicit selection by the user.
    if (pin.userOnly) return 'selectionRequired ' + pin.id
  }
}

function selectRoots(profile: WorkerProfile, directory: ProfiledTurn['directory']) {
  const { host, installed, catalog, routes } = directory
  const selections: { action: string, origin: string }[] = []
  for (const { origin, query, operation, major, id } of profile.guides) {
    const matches = findGuide({ query, host, installed, catalog, routes })
    const hit = Array.isArray(matches) && matches.length === 1 ? matches[0] : undefined
    const pin = profile.pins.find(row => row.id === id)
    if (!origin.trim() || !query.trim() || !hit || hit.availability === 'incompatible' ||
        hit.effect !== 'read' || hit.operation !== operation || hit.major !== major ||
        !pin?.action || pin.directory || hit.guide !== pin.action) return unsupported('guide ' + id)
    selections.push({ action: pin.action, origin })
  }
  return { kind: 'selected', selections } as const
}

function prepare(profile: WorkerProfile, directory: ProfiledTurn['directory'], skills: ProfiledTurn['skills']) {
  const required: Guide[] = []
  const sources: Source[] = []
  for (const { digest, body, origin } of profile.blocks) {
    if (!origin.trim() || !body.trim()) return unsupported('preprompt')
    required.push({ digest, body })
    sources.push({ digest, origin })
  }
  const roots = selectRoots(profile, directory)
  if (roots.kind === 'unsupported') return roots
  const mismatch = checkPins(profile.pins, skills.manifest)
  if (mismatch) return unsupported(mismatch)
  const { client, files, grants, maxBytes } = skills
  const selected = roots.selections.map(row => row.action)
  // Traverse only the approved edges, even if the observed manifest has been edited.
  const plan = planSkills({ client, files, grants, maxBytes, selected, manifest: profile.pins, requireAll: true })
  if (!plan.stage) return unsupported(plan.error + ' ' + plan.at)
  for (const { path, sha256: digest, owners } of plan.stage) {
    const bytes = files.get(path)
    if (!bytes) return unsupported('missingFile ' + path)
    const body = Buffer.from(bytes).toString('utf8')
    if (!body.trim()) return unsupported('emptyGuide ' + path)
    required.push({ digest, body })
    for (const { action, origin } of roots.selections)
      if (owners.includes(action)) sources.push({ digest, origin, path, owner: action })
  }
  return { kind: 'prepared', required, sources } as const
}

// The provider must retain this opaque step key alongside Runner's own scope.
function receiptStep(scope: readonly string[]) {
  return 'profile/v1/' + createHash('sha256').update(JSON.stringify(scope)).digest('hex')
}

function context(options: Run['optional'], skills: ProfiledTurn['skills'], granted: (id: string) => boolean, missing: () => Skill | undefined) {
  const entries = options.map(({ id, digest, about, load }) => ({ id, digest, about, load }))
  const allowed = entries.filter(({ id, digest }) => granted(id) &&
    !skills.manifest.some(row => row.id === id || row.action === id || row.sha256 === digest) &&
    entries.filter(row => row.id === id).length === 1)
  return allowed.map(({ id, digest, about, load }) => ({
    id, digest, about,
    async load() {
      const body = await load.call({ id, digest, about, load })
      if (!granted(id) || missing()) throw Error('Context access ended')
      return body
    },
  }))
}

type Assignment = Omit<ProfiledTurn, 'ticket' | 'include'>

function selectStep(input: Assignment, run: ProfiledTurn['run'], binding: Binding) {
  const { project, profile: approved } = input
  const profile = structuredClone(approved)
  const { revision, step, hosted, progressIntervalMs, limits, maxGuideBytes, tools } = run
  const { role } = binding
  if (!profile || run.required !== undefined || !project.trim() || profile.project !== project ||
      profile.checkout !== revision || profile.role !== role || profile.step !== step ||
      !step.trim() || !profile.revision.trim() || !profile.blocks.length) return unsupported('profile')
  const permitted = [...tools.permitted]
  const required = [...new Set([...tools.required, ...profile.requiredTools])]
  const { turns, callsPerTurn, deadlineMs, spendCap } = limits
  const { host, catalog, routes, installed } = input.directory
  const { client, grants, files, maxBytes, manifest } = input.skills
  const directory = { host, catalog, routes, installed }
  const skills = { client, grants, files, maxBytes, manifest }
  const scope = [project, host, client, step, revision, profile.revision]
  const prepared = prepare(profile, directory, skills)
  if (prepared.kind === 'unsupported') return prepared
  // Ask the caller's current grants each time. A replaced or unreadable set ends the access as well.
  const granted = (id: string) => {
    try { return input.skills.grants.has(id) } catch { return false }
  }
  const missing = () => profile.pins.find(pin => !granted(pin.id))
  const optional = context(run.optional, skills, granted, missing)
  const settings: Run = {
    binding, revision, hosted, progressIntervalMs, maxGuideBytes,
    limits: { turns, callsPerTurn, deadlineMs, spendCap }, tools: { permitted, required },
    step: receiptStep(scope), required: prepared.required, optional,
  }
  const denied = missing()
  if (denied) return unsupported('missingGrant ' + denied.id)
  return { ...prepared, granted, settings, missing, step }
}

/**
 * Read the instructions that a turn with this profile would deliver now, for a reader who may see them. It starts, sends and saves nothing.
 * @param input - The assignment of the turn without its ticket. No optional context is loaded.
 * @param clock - Milliseconds on the same clock as the Runner deadline.
 * @param receiver - The intended provider, if known. Only its declared limits are read. Pass it before reserving a fresh thread.
 * @returns Each required body once, in delivery order, with its sources. Otherwise the reasons that a turn would give for the same local check.
 * With a receiver, the answer says whether it declared its limits. Unknown support is no reason to launch a worker or reserve paid capacity.
 * A declaration is no evidence either. A preview grants no authority. Claim ownership, funding and the settings of the provider stay unchecked until runProfiledTurn.
 */
export function previewProfile(input: Assignment, clock: () => number, receiver?: Pick<Provider, 'unsupported'>) {
  let step = 'profile'
  try {
    const { run } = input
    const binding = copyBinding(run.binding)
    const selected = selectStep(input, run, binding)
    if (selected.kind === 'unsupported') return selected
    if (!identified(binding)) return unsupported('binding')
    step = 'instructions'
    const { settings, sources, missing } = selected
    const { guides, invalid } = preflight(settings, binding, clock())
    if (invalid.length) return { kind: 'unsupported', unmet: invalid } as const
    const declared = receiver?.unsupported
    const refused = checkReceiver({ unsupported: declared }, binding, guides.size)
    if (refused.length) return { kind: 'unsupported', unmet: refused } as const
    const unknown = receiver && undeclared({ unsupported: declared }, binding, guides.size)
    if (unknown) return unsupported(unknown)
    step = 'deadline'
    const now = clock()
    if (!(now >= 0 && now < settings.limits.deadlineMs)) return unsupported(step)
    const denied = missing()
    if (denied) return unsupported('missingGrant ' + denied.id)
    return { kind: 'preview', required: [...guides.values()], sources,
      ...(receiver && { receiver: declared ? 'declared' as const : 'unknown' as const }) } as const
  } catch {
    return unsupported(step)
  }
}

/**
 * Check the current profile before opening or resuming a worker for one ticket turn.
 * @param input - Authorize the attempt before calling. A refresh can retire a matching handle.
 * The provider must enforce access at each effect. The ticket is opaque prompt text.
 * @param clock - Milliseconds on the same clock as the Runner deadline.
 * @returns A refusal or Runner outcome. After readiness, include required sources
 * and optional context sent. No session handle survives for a later unchecked turn.
 */
export async function runProfiledTurn(input: ProfiledTurn, provider: Provider, store: Store, clock: () => number) {
  let binding: Binding | undefined, selected: ReturnType<typeof selectStep>, ticket: string, include: Set<string>
  try {
    const run = input.run
    binding = copyBinding(run.binding)
    ticket = input.ticket
    selected = selectStep(input, run, binding)
    include = new Set(input.include)
  } catch {
    if (binding) retireSession(binding, store)
    return unsupported('profile')
  }
  if (selected.kind === 'unsupported') {
    retireSession(binding, store)
    return selected
  }
  const { settings, sources, granted, missing, step } = selected
  const canUse = (id?: string) => !missing() && (id === undefined || granted(id))
  const session = await openSession(settings, provider, store, clock, canUse)
  if (session.kind === 'unsupported' && session.setup) session.setup.step = step
  if (session.kind !== 'ready') return session
  const loaded: string[] = []
  const sent = new Set(settings.required.map(row => row.digest))
  for (const { id, digest } of settings.optional) {
    if (!include.has(id) || sent.has(digest) || !granted(id)) continue
    if (missing()) break
    if (await session.loadOptional(id)) {
      loaded.push(id)
      sent.add(digest)
    }
  }
  const denied = missing()
  if (denied) return unsupported('missingGrant ' + denied.id)
  const result = await session.turn(ticket)
  if ('setup' in result && result.setup) result.setup.step = step
  const available = session.optional.filter(row => granted(row.id))
  return { ...result, sources, optional: available, loaded }
}
