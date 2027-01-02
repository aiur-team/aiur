import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { dirname, isAbsolute, join, sep } from 'node:path'

/** One approved test on an existing setup. limitRef carries the digest of the whole approval into the admission. */
export type Approval = {
  reference: string, route: string, funding: 'subscription' | 'metered', maximum: number, expiresMs: number, limitRef: string
  /** The same file is still there and has not expired. */
  current(): boolean
}
/** Without an approval this is the dedicated, included-only profile. */
export type Subscription = { profile: string, approval?: Approval }

/** Public diagnostics contain no provider response or account information. */
export class TrialHold extends Error {}

/** The operator supplies a private, dedicated, signed-in Codex home. Only the CLI handles login. */
export function privateProfile(path: string | undefined) {
  if (!path || !isAbsolute(path) || path !== realpathSync(path)) throw new TrialHold('private profile required')
  for (const dir of [path, dirname(path)]) {
    const info = lstatSync(dir)
    if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077))
      throw new TrialHold('private profile required')
  }
  for (let dir = path; dir !== dirname(dir); dir = dirname(dir))
    if (['.git', 'AGENTS.md', 'AGENTS.override.md', '.codex', '.agents'].some(name => existsSync(join(dir, name))))
      throw new TrialHold('isolated directory required')
  for (const extra of ['config.toml', 'hooks.json', 'instructions.md', 'rules'])
    if (existsSync(join(path, extra))) throw new TrialHold('dedicated profile required')
  return path
}

/** Readers may reopen the original profile. A new qualification must have no saved attempt. */
export function availableProfile(path: string | undefined) {
  const profile = privateProfile(path)
  if (existsSync(join(dirname(profile), 'qualification'))) throw new TrialHold('attempt already reserved')
  return profile
}

/** One directory per operator setup. Its existence also holds a restart after an uncertain submission. */
export function claimRun(profile: string) {
  const directory = join(dirname(privateProfile(profile)), 'qualification')
  try { mkdirSync(directory, { mode: 0o700 }) } catch { throw new TrialHold('cannot reserve a new attempt') }
  return directory
}

const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')

const routes = { subscription: 'codex-subscription', metered: 'codex-credits' }

/**
 * Read the operator's approval of one test from its own private folder. It is a statement by that operator.
 * Nothing here can authenticate it. A reader of the original turn may still use it after it expired.
 */
export function readApproval(path: string | undefined, use: 'start' | 'read' = 'start') {
  let bytes: Buffer, folder: string
  function load(file: string) {
    const info = lstatSync(file)
    if (!info.isFile() || info.nlink !== 1 || info.uid !== process.getuid?.() || (info.mode & 0o077) || info.size > 4096) throw Error()
    return readFileSync(file)
  }
  try {
    if (!path || !isAbsolute(path) || path !== realpathSync(path)) throw Error()
    folder = privateProfile(dirname(path))
    bytes = load(path)
  } catch { throw new TrialHold('private approval required') }
  let given: Record<string, unknown>
  try { given = record(JSON.parse(bytes.toString('utf8'))) } catch { throw new TrialHold('approval incomplete') }
  const { reference, route, funding, maximumCredits: maximum, automaticTopUp, expiresMs, profile } = given
  const fields = 'automaticTopUp,expiresMs,folder,funding,maximumCredits,profile,reference,route'
  if (Object.keys(given).sort().join() !== fields || typeof reference !== 'string' || !reference.trim() ||
      (funding !== 'subscription' && funding !== 'metered') || route !== routes[funding] ||
      typeof maximum !== 'number' || !Number.isFinite(maximum) || (funding === 'metered' ? maximum <= 0 : maximum !== 0) ||
      automaticTopUp !== false || typeof expiresMs !== 'number' || !Number.isSafeInteger(expiresMs) || given.folder !== folder ||
      typeof profile !== 'string' || !isAbsolute(profile) || (profile + sep).startsWith(folder + sep) || (folder + sep).startsWith(profile + sep))
    throw new TrialHold('approval incomplete')
  if (use === 'start' && (expiresMs <= Date.now() || expiresMs > Date.now() + 86_400_000)) throw new TrialHold('approval not current')
  const current = () => {
    try { return Date.now() < expiresMs && load(path).equals(bytes) } catch { return false }
  }
  const approval: Approval = { reference, route, funding, maximum, expiresMs, limitRef: 'test-approval:' + sha256(bytes), current }
  return { profile, folder, approval }
}

const unverified = (name: string) => new TrialHold('setting not verified: ' + name)

/** An approved test may use the operator's ordinary Codex home. Its settings need readControls before any start. */
export function existingSetup(path: string) {
  try {
    if (!isAbsolute(path) || path !== realpathSync(path)) throw Error()
    const info = lstatSync(path), parent = lstatSync(dirname(path))
    if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077) || (parent.mode & 0o022)) throw Error()
  } catch { throw new TrialHold('private profile required') }
  // No reply reports command rules. Hold for instruction files here too, before the attempt is reserved.
  for (const name of ['rules', 'AGENTS.md', 'AGENTS.override.md', 'instructions.md'])
    if (existsSync(join(path, name))) throw unverified(name)
  return path
}

// The exercise sets these itself. They must still hold after every other source was applied.
const required: Record<string, unknown> = {
  model_provider: 'openai', forced_login_method: 'chatgpt', web_search: 'disabled', project_doc_max_bytes: 0,
  analytics: { enabled: false }, check_for_update_on_startup: false,
}
const switches = ['shell_tool', 'view_image', 'goals', 'apps', 'plugins', 'unified_exec', 'multi_agent', 'multi_agent_v2', 'hooks',
  'memories', 'skill_mcp_dependency_install']
// Display and model choices, or values that the thread request sets and its reply confirms.
const harmless = new Set(['model', 'review_model', 'model_reasoning_effort', 'model_reasoning_summary', 'model_verbosity', 'personality',
  'approval_policy', 'approvals_reviewer', 'sandbox_mode', 'file_opener',
  'hide_agent_reasoning', 'show_raw_agent_reasoning'])

// The same inside a group. Every other member holds.
const groups: Record<string, readonly string[]> = {
  sandbox_workspace_write: ['writable_roots', 'network_access', 'exclude_tmpdir_env_var', 'exclude_slash_tmp'],
  tui: ['alternate_screen', 'animations', 'auto_recap', 'model_availability_nux', 'notification_condition', 'notification_method', 'notifications',
    'raw_output_mode', 'show_tooltips', 'status_line', 'status_line_use_colors', 'terminal_title', 'theme', 'vim_mode_default'],
  notice: ['fast_default_opt_out', 'hide_full_access_warning', 'hide_gov_cloud_guidance', 'hide_gpt-5.1-codex-max_migration_prompt',
    'hide_gpt5_1_migration_prompt', 'hide_rate_limit_model_nudge', 'hide_world_writable_warning', 'model_migrations'],
}

const simple = (value: unknown) => value === null || typeof value !== 'object'
const members = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : undefined

function checkGroup(name: string, value: unknown) {
  const found = members(value)
  if (!found) throw unverified(name)
  for (const [key, part] of found)
    if (!unset(part) && (!groups[name].includes(key) || !(simple(part) || Object.values(part).every(simple)))) throw unverified(name + '.' + label(key))
}

/** The trust in other folders. It only matters for a project layer, which holds anyway. */
function trustOnly(value: unknown) {
  return members(value)?.every(([, project]) => members(project)?.every(([key, level]) => key === 'trust_level' && simple(level)))
}

/** Nothing configured, including a group in which nothing is configured. */
function unset(value: unknown): boolean {
  return value == null || (typeof value === 'object' && Object.values(value).every(unset))
}

/** A name can be private too. Only print what looks like an ordinary setting. */
const label = (name: string) => /^[a-z][a-z0-9_]{0,60}$/.test(name) ? name : 'a setting'

function checkSettings(config: Record<string, unknown>) {
  for (const [name, value] of Object.entries(required)) if (!isDeepStrictEqual(config[name], value)) throw unverified(name)
  const { features } = config
  if (!features || typeof features !== 'object' || Array.isArray(features)) throw unverified('features')
  const found = new Map<string, unknown>(Object.entries(features))
  for (const name of switches) if (found.get(name) !== false) throw unverified('features.' + name)
  for (const [name, value] of found) if (value !== false && !unset(value)) throw unverified('features.' + label(name))
  for (const [name, value] of Object.entries(config)) {
    if (Object.hasOwn(required, name) || name === 'features' || unset(value)) continue
    if (Object.hasOwn(groups, name)) checkGroup(name, value)
    else if (name === 'projects' ? !trustOnly(value) : !harmless.has(name) || (name !== 'approval_policy' && !simple(value))) throw unverified(label(name))
  }
}

/** Only our flags and this home's own file may set anything. */
function checkLayers(raw: unknown, file: string) {
  if (!Array.isArray(raw)) throw unverified('layer')
  const seen: unknown[] = []
  for (const { name, config, disabledReason } of raw.map(record)) {
    const source = record(name)
    seen.push(source.type)
    const known = source.type === 'sessionFlags' || source.type === 'packagedDefaults' ||
      (source.type === 'user' && source.file === file && source.profile === null) ||
      (source.type === 'system' && unset(config))
    if (!known || disabledReason !== null) throw unverified('layer')
  }
  if (!seen.includes('sessionFlags') || !seen.includes('user')) throw unverified('layer')
}

/** One complete answer for exactly this folder. */
function only(reply: unknown, cwd: string, name: string) {
  const { data } = record(reply)
  const entry = Array.isArray(data) && data.length === 1 ? record(data[0]) : undefined
  if (!entry || entry.cwd !== cwd || !Array.isArray(entry[name]) || !Array.isArray(entry.errors) || entry.errors.length ||
      (entry.warnings !== undefined && !unset(entry.warnings))) throw unverified(name)
  return entry[name].map(record)
}

/**
 * Note the settings file before a client starts. Its change times count too, so putting the old bytes back is a change.
 * current() also repeats the folder's own checks.
 */
export function watchSettings(profile: string) {
  const file = join(profile, 'config.toml')
  const state = () => {
    existingSetup(profile)
    if (!lstatSync(file, { throwIfNoEntry: false })) return 'none'
    const marks = [lstatSync(file, { bigint: true }), statSync(file, { bigint: true })].flatMap(({ dev, ino, mtimeNs, ctimeNs }) => [dev, ino, mtimeNs, ctimeNs])
    return marks.join() + ',' + sha256(readFileSync(file))
  }
  const digest = state()
  return { file, digest, current() { try { return state() === digest } catch { return false } } }
}

/**
 * Prove an existing setup's effective controls from the running client. An unknown, unreadable or changed setting holds
 * and is named without its value. No raw reply leaves this function. Call it again before the send and compare the digests.
 */
export async function readControls(server: Reader, cwd: string, profile: string, { file, digest, current } = watchSettings(profile)) {
  const managed = record(await server.call('configRequirements/read', {}))
  if (managed.requirements !== null) throw unverified('requirements')
  const { config, layers } = record(await server.call('config/read', { includeLayers: true, cwd }))
  const effective = record(config)
  checkSettings(effective)
  checkLayers(layers, file)
  const hooks = only(await server.call('hooks/list', { cwds: [cwd] }), cwd, 'hooks')
  if (hooks.some(hook => hook.enabled !== false)) throw unverified('hooks')
  const skills = only(await server.call('skills/list', { cwds: [cwd], forceReload: true }), cwd, 'skills')
  if (skills.some(skill => skill.enabled !== false && skill.scope !== 'system')) throw unverified('skills')
  if (!current()) throw new TrialHold('settings changed')
  return { digest: sha256(JSON.stringify([digest, effective, hooks, skills])), current }
}

// A double tells all such amounts apart and gives their difference to the last digit. Anything larger or finer is unknown.
const amount = /^\d{1,9}(\.\d{1,6})?$/

/** Read only the finite credit balance of the same single bucket. */
export async function creditBalance(server: Reader) {
  const usage = record(await server.call('account/rateLimits/read', null)), bucket = record(usage.rateLimits)
  const { unlimited, balance } = record(bucket.credits)
  if (bucket.limitId === 'codex' && isDeepStrictEqual(usage.rateLimitsByLimitId, { codex: bucket }) &&
      unlimited === false && typeof balance === 'string') return balance
}

/** What the whole account gained or lost between two readings. Other sessions and late charges count too. */
export function balanceChange(before: string | undefined, after: string | undefined) {
  if (!before || !after || !amount.test(before) || !amount.test(after)) return 'unknown'
  return String(Number((Number(after) - Number(before)).toFixed(6)))
}

type Reader = { call(method: string, params: object | null): Promise<unknown> }

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TrialHold('incomplete reply')
  return value as Record<string, unknown>
}

function onePage(reply: unknown) {
  const { data, nextCursor } = record(reply)
  if (!Array.isArray(data) || nextCursor !== null) throw new TrialHold('incomplete list')
  return data.map(record)
}

function headroom(raw: unknown, deadline: number) {
  const { usedPercent, windowDurationMins, resetsAt } = record(raw)
  return typeof usedPercent === 'number' && usedPercent >= 0 && usedPercent < 80 &&
    typeof windowDurationMins === 'number' && Number.isSafeInteger(windowDurationMins) && windowDurationMins > 0 &&
    typeof resetsAt === 'number' && Number.isSafeInteger(resetsAt) && resetsAt * 1000 > deadline
}

/** Charge elapsed time even when the host corrects its wall clock during a turn. */
export function boundedClock() {
  const start = performance.now(), epoch = Date.now()
  let last = epoch
  return () => {
    last = Math.max(last, Date.now(), epoch + Math.floor(performance.now() - start))
    return last
  }
}

/** Spendable credits need an approval, a finite balance and no more than it allows. This does not cap one turn. */
function checkCredits(raw: unknown, approval?: Approval) {
  const { hasCredits, unlimited, balance } = record(raw)
  if (approval?.funding === 'metered') {
    if (hasCredits !== true || unlimited !== false || typeof balance !== 'string' || !amount.test(balance) ||
        Number(balance) <= 0 || Number(balance) > approval.maximum) throw new TrialHold('approved credits unconfirmed')
  } else if (hasCredits !== false || unlimited !== false ||
      typeof balance !== 'string' || !/^0+(\.0+)?$/.test(balance))
    throw new TrialHold('paid fallback not excluded')
  return balance
}

/** Only a current personal plan with one unambiguous bucket. No raw reply leaves this function. */
export async function readPlan(server: Reader, remainingMs: number, writerDeadline = 0, approval?: Approval) {
  const clock = boundedClock(), observed = clock()
  const current = () => Date.now() >= observed && clock() - observed < 10_000
  if (!Number.isSafeInteger(writerDeadline) || writerDeadline < 0 ||
      !Number.isSafeInteger(remainingMs) || remainingMs <= 0 || remainingMs > 30_000) throw new TrialHold('invalid time limit')
  const info = record(await server.call('account/read', { refreshToken: false }))
  if (info.account === null) throw new TrialHold('sign in to the private profile')
  const account = record(info.account)
  if (account.type !== 'chatgpt' || typeof account.planType !== 'string' ||
      !['plus', 'pro', 'prolite', 'promax'].includes(account.planType))
    throw new TrialHold('personal subscription required')
  if (onePage(await server.call('mcpServerStatus/list', {})).length) throw new TrialHold('extra tools present')
  const models = onePage(await server.call('model/list', {})).filter(m => m.isDefault === true && m.hidden === false)
  const model = models[0]?.model
  if (models.length !== 1 || typeof model !== 'string' || !/^[a-z0-9][-a-z0-9.]{0,95}$/.test(model))
    throw new TrialHold('no unique default model')
  const usage = record(await server.call('account/rateLimits/read', null))
  const bucket = record(usage.rateLimits)
  if (usage.ordinaryUsageAllowed !== true || bucket.planType !== account.planType || bucket.limitId !== 'codex' ||
      !isDeepStrictEqual(usage.rateLimitsByLimitId, { codex: bucket }) ||
      (bucket.normalModelSlug !== null && bucket.normalModelSlug !== model) ||
      bucket.spendControlReached !== false || bucket.rateLimitReachedType !== null)
    throw new TrialHold('included access unconfirmed')
  const credits = checkCredits(bucket.credits, approval)
  const deadline = Math.max(writerDeadline, clock() + remainingMs)
  if (!current() || !headroom(bucket.primary, deadline) ||
      (bucket.secondary !== null && !headroom(bucket.secondary, deadline)))
    throw new TrialHold('insufficient or stale allowance')
  return { model, current, credits }
}
