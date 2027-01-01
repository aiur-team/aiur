import { analyzeOrder } from '../group-build-order/planner/analyzeOrder.ts'
import { readQueueGroups } from '../group-queue/src/queue.ts'

/** Public projection of a live desk entry. Never put the journal or donor settings here. */
export type Pick = {
  issue: number, op: string, generation: string, expiresAtMs: number,
  files: readonly string[], packetDigest: string
}

/** The lead publishes the whole open order. Only open prerequisites occur in dependencies. */
export type OrderPage = {
  queue: 'aiur/v1', project: 'aiur', mode: 'planning' | 'pickup', base: string, revision: string,
  order: string[], holds: string[], priorities: Record<string,number>, dependencies: Record<string,number[]>,
  conflicts: [string,string][], claims: Pick[]
}

type Offer = { issue: number, files: string[], needs: number[] }

function expect(value: unknown): asserts value {
  if (!value) throw Error('Incomplete or changed Build Queue. Refresh the published order.')
}

const positive = (n: unknown) => Number.isSafeInteger(n) && Number(n) > 0
const id = (k: string) => positive(Number(k)) && String(Number(k)) === k

/** Read one pinned, project-owned snapshot. This never gives permission to write. */
export async function readOrderPage(get: (path: string) => unknown, base: string) {
  const path = 'contents/docs/product-review/queue/queue.json?ref=handoff%2Fv1-lead'
  const record = await get(path) as { type: string, encoding: string, content: string }
  expect(record?.type === 'file' && record.encoding === 'base64' && typeof record.content === 'string')
  const page: OrderPage = JSON.parse(Buffer.from(record.content,'base64').toString('utf8'))
  expect(page?.base === base)
  return page
}

function checkClaims(claims: Pick[], keys: Set<string>) {
  expect(Array.isArray(claims))
  const files = new Set<string>(), owners = new Set<number>(), operations = new Set<string>()
  for (const pick of claims) {
    expect(positive(pick.issue) && keys.has(String(pick.issue)) && !owners.has(pick.issue))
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

/**
 * Read canonical project rank and structural holds from the two V1 components.
 * An expired or unreturned pickup still occupies its scope. Only the desk can release it.
 */
export function pickupQueue(page: OrderPage) {
  const { project, queue, order, holds, revision, dependencies, priorities, conflicts, mode } = page
  expect(queue === 'aiur/v1' && project === 'aiur' && (mode === 'pickup' || mode === 'planning'))
  expect(typeof page.base === 'string' && /^[a-f0-9]{40}$/.test(page.base))
  expect(Array.isArray(order) && Array.isArray(holds) && order.every(id))
  const keys = new Set(order)
  expect(holds.every(k => keys.has(k)))
  expect(priorities && Object.keys(priorities).length === order.length)
  expect(order.every((k,i) => positive(priorities[k]) && priorities[k] <= 99 &&
    (!i || priorities[order[i-1]] <= priorities[k])))
  const projects = Object.fromEntries(order.map(k => [k,project]))
  const saved = readQueueGroups({ project,queue,expected:revision }, {
    allowed: name => name === queue,
    read: () => ({ queue,revision,projects,order,holds,accounts:[],weights:{[project]:1},weeklyBps:{} })
  })
  expect(typeof saved !== 'string')
  expect(dependencies && !Array.isArray(dependencies) && typeof dependencies === 'object' && Array.isArray(conflicts))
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
  const claims = mode === 'planning' ? [] : page.claims
  checkClaims(claims,keys)
  const held = new Set([...holds,...plan.holds.map(h => h.ticket)])
  const positions = new Map(saved.order.map((key,i)=>[key,i+1]))

  function position(task: Offer, priority: number, own?: string) {
    const key = String(task.issue)
    if (mode !== 'pickup' || !keys.has(key) || held.has(key) || task.needs.some(n=>keys.has(String(n)))) return
    expect(priority === priorities[key])
    for (const other of claims) {
      if (other.op === own && other.issue === task.issue) continue
      if (other.issue === task.issue || other.files.some(file=>task.files.includes(file))) return
      if (plan.conflicts.some(pair=>pair.includes(key) && pair.includes(String(other.issue)))) return
    }
    return positions.get(key)
  }
  return { revision, position,claims }
}
