import { analyzeOrder } from '../group-build-order/planner/analyzeOrder.ts'
import { readQueueGroups } from '../group-queue/src/queue.ts'

/** Public projection of a desk entry. Never put the journal or donor settings here. */
export type Pick = {
  issue: number, op: string, generation: string, expiresAtMs: number,
  files: readonly string[], packetDigest: string
}

/** One bounded contribution. The owner's final action stays visible and outside it. */
export type Unit = { issue: number, title: string, caller: string, files: string[], needs: number[], ownerAction?: string
  /** The merged PR that delivered each completed prerequisite. */
  proofs: Record<string,number> }
/** A ticket in queue order. Any reason in waits means that nobody may start it now. */
export type Standing = { issue: number, position: number, priority: number, task?: Unit, waits: string[]
  /** Only other people's current work holds it. */
  busy: boolean }

/** The lead publishes the whole open order. Only open prerequisites occur in dependencies. */
export type OrderPage = {
  queue: 'aiur/v1', project: 'aiur', mode: 'planning' | 'pickup', base: string, revision: string,
  order: string[], holds: string[], priorities: Record<string,number>, dependencies: Record<string,number[]>,
  conflicts: [string,string][], claims: Pick[]
  /** One untrusted entry per ticket. An incomplete entry holds only its own ticket. */
  donations: Record<string,unknown>
}

function expect(value: unknown): asserts value {
  if (!value) throw Error('Incomplete or changed Build Queue. Refresh the published order.')
}

const positive = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) > 0
const id = (k: string) => positive(Number(k)) && String(Number(k)) === k
const record = (value: unknown): value is Record<string,unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
// One printable line, so published text cannot imitate another part of the output.
const line = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value.length <= 600 &&
  !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
const list = <T,>(value: unknown, valid: (item: unknown) => item is T): value is T[] =>
  Array.isArray(value) && value.length <= 20 && value.every(valid) && new Set(value).size === value.length

const merged = (value: unknown): value is Record<string,number> => record(value) && Object.keys(value).length <= 20 &&
  Object.entries(value).every(([issue,pr]) => id(issue) && positive(pr))

// Component source, tests, guides and fixtures. The pickup and claim rules cannot be lent out by their own queue,
// and neither can agent rules, package manifests or lock files. Separate example guides are fine.
const ruled = /\/(?:AGENTS|CLAUDE)\.md$|\/(?:package|package-lock|npm-shrinkwrap)\.json$/i
const owned = /^components\/(?:donate|work-claims)\/(?!examples\/(?!README)[A-Z-]+\.md$)/
const file = (value: unknown): value is string => typeof value === 'string' && !owned.test(value) && !ruled.test(value) &&
  /^components\/[a-z0-9-]+\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:[cm]?ts|tsx|[cm]?js|rs|sh|css|md|json)$/.test(value)

/**
 * Read one pinned, project-owned snapshot. This never gives permission to write.
 * @param base - The current V1 commit. Omit it only to display the queue.
 */
export async function readOrderPage(get: (path: string) => unknown, base?: string) {
  const path = 'contents/docs/product-review/queue/queue.json?ref=handoff%2Fv1-lead'
  const row = await get(path) as { type: string, encoding: string, content: string }
  expect(row?.type === 'file' && row.encoding === 'base64' && typeof row.content === 'string')
  const page: OrderPage = JSON.parse(Buffer.from(row.content,'base64').toString('utf8'))
  if (base !== undefined && page?.base !== base) {
    // A damaged page is no delay, however its reader fails.
    let whole = false
    try { whole = !!pickupQueue(page) } catch { /* The next line stops. */ }
    expect(whole)
    throw Error('The queue does not cover the newest V1 commit yet. Run next in this checkout and follow that answer.')
  }
  return page
}

function checkClaims(claims: Pick[]) {
  expect(Array.isArray(claims))
  const files = new Set<string>(), owners = new Set<number>(), operations = new Set<string>()
  for (const pick of claims) {
    // A closed ticket leaves the order before its last writer hands back. Its files stay occupied.
    expect(positive(pick.issue) && !owners.has(pick.issue))
    expect(typeof pick.op === 'string' && /^[a-f0-9]{64}$/.test(pick.op) && !operations.has(pick.op))
    expect(typeof pick.packetDigest === 'string' && /^[a-f0-9]{64}$/.test(pick.packetDigest))
    expect(typeof pick.generation === 'string' && /^[1-9]\d*$/.test(pick.generation) && positive(pick.expiresAtMs))
    expect(Array.isArray(pick.files) && pick.files.length)
    for (const file of pick.files) {
      expect(typeof file === 'string' && file.length && !files.has(file))
      files.add(file)
    }
    owners.add(pick.issue)
    operations.add(pick.op)
  }
}

/** Read one entry on its own. Each missing or unreadable field is a reason to wait, never a default. */
function readUnit(issue: number, entry: unknown): { task?: Unit, waits: string[] } {
  if (!record(entry)) return { waits: ['No contribution is described'] }
  const { title, outcome, files, needs, offered, holds, ownerAction } = entry
  const waits: string[] = []
  if (offered !== true) waits.push('Not offered')
  if (!list(holds,line)) waits.push('Holds unreadable')
  else waits.push(...holds)
  if (!line(title)) waits.push('No exact title')
  if (!line(outcome)) waits.push('No bounded outcome')
  if (!Array.isArray(files) || !files.length) waits.push('No exact files named')
  else if (!list(files,file)) waits.push('A file needs the owner')
  if (!merged(needs)) waits.push('Prerequisites unreadable')
  if (ownerAction !== undefined && !line(ownerAction)) waits.push('Owner action unreadable')
  if (!line(title) || !line(outcome) || !list(files,file) || !files.length || !merged(needs)) return { waits }
  return { waits, task: { issue, title, caller:outcome, files, needs:Object.keys(needs).map(Number), proofs:needs, ...(line(ownerAction) && { ownerAction }) } }
}

/**
 * Read canonical project rank and structural holds from the two V1 components. Every queued ticket takes this path.
 * An expired or unreturned pickup still occupies its scope. Only the desk can release it.
 */
export function pickupQueue(page: OrderPage) {
  const { project, queue, order, holds, revision, dependencies, priorities, conflicts, mode, donations } = page
  expect(queue === 'aiur/v1' && project === 'aiur' && (mode === 'pickup' || mode === 'planning'))
  expect(typeof page.base === 'string' && /^[a-f0-9]{40}$/.test(page.base))
  expect(Array.isArray(order) && Array.isArray(holds) && order.every(id))
  const keys = new Set(order)
  expect(holds.every(k => keys.has(k)))
  expect(record(priorities) && Object.keys(priorities).length === order.length)
  expect(order.every((k,i) => positive(priorities[k]) && priorities[k] <= 99 &&
    (!i || priorities[order[i-1]] <= priorities[k])))
  const projects = Object.fromEntries(order.map(k => [k,project]))
  const saved = readQueueGroups({ project,queue,expected:revision }, {
    allowed: name => name === queue,
    read: () => ({ queue,revision,projects,order,holds,accounts:[],weights:{[project]:1},weeklyBps:{} })
  })
  expect(typeof saved !== 'string')
  expect(record(dependencies) && Array.isArray(conflicts) && record(donations))
  const inputs = Object.entries(dependencies).flatMap(([from,needs]) => {
    expect(keys.has(from) && Array.isArray(needs) && needs.every(positive))
    return needs.map(n => ({ from,to:String(n),kind:'depends_on' as const }))
  })
  const pairs = conflicts.map(pair => {
    expect(Array.isArray(pair) && pair.length === 2 && pair[0] !== pair[1])
    return { from:pair[0],to:pair[1],kind:'serializes_with' as const }
  })
  const plan = analyzeOrder({ revision,tickets:saved.order.map(id=>({id})),gates:[],edges:[...inputs,...pairs] })
  expect(plan.ok)
  const { conflicts: serialized, holds: unmet } = plan
  const claims = mode === 'planning' ? [] : page.claims
  checkClaims(claims)
  const positions = new Map(saved.order.map((key,i)=>[key,i+1]))

  /** @param own - This caller's confirmed operation. It never blocks itself. */
  function find(issue: number, own?: string): Standing | undefined {
    const key = String(issue), position = positions.get(key)
    if (!position) return
    const { task, waits } = readUnit(issue,donations[key])
    const open = unmet.filter(hold => hold.ticket === key).map(hold => '#' + hold.on)
    if (open.length) waits.push('Needs ' + open.join(', '))
    if (holds.includes(key) && !waits.length) waits.push('Held in the queue')
    const before = waits.length
    for (const other of claims) {
      if (other.op === own && other.issue === issue) continue
      if (other.issue === issue) waits.push('Someone works on it, or its return waits for a check')
      else if (task && other.files.some(name => task.files.includes(name))) waits.push('Shares a file with #' + other.issue)
      else if (serialized.some(pair => pair.includes(key) && pair.includes(String(other.issue)))) waits.push('Must follow #' + other.issue)
    }
    const occupied = waits.length - before
    if (task?.needs.some(n => keys.has(String(n)))) waits.push('A prerequisite is still open')
    if (mode !== 'pickup') waits.push('Pickup is not open')
    return { issue, position, priority:priorities[key], waits, ...(task && { task }), busy:occupied > 0 && occupied === waits.length }
  }
  return { revision, claims, find, issues: saved.order.map(Number) }
}
