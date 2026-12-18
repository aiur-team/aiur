// Extra examples for interpreting existing tickets. No new dependencies or acceptance authority.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

export type Example = {
  id: string, trial: string | null, decision: string, cases: Record<string,[string,string]>
}
type Ticket = { id: string, component: string, tracker: number | null, title: string }
export const ranges = ['01-13','14-26','27-39','40-52','53-65','66-78']

export function validate(rows: Example[], tickets: Ticket[]) {
  const ids = [...new Set(tickets.map(t=>t.component))]
  assert.equal(ids.length,78)
  assert.deepEqual(rows.map(r=>r.id),ids,'Component coverage')
  const inputs = new Set<string>()
  for (const row of rows) {
    const keys = tickets.filter(t=>t.component===row.id).map(t=>t.id)
    assert.deepEqual(Object.keys(row.cases),keys,row.id+' ticket coverage')
    assert(row.trial===null || keys.includes(row.trial),row.id+' dependency trial owner')
    function prose(text: string, min: number, max: number) {
      assert(typeof text==='string' && text.trim().length>=min && text.length<=max &&
        !/[<>|\n\r\x60]|\{\{|chatgpt\.com\/c\/|chatgpt\.site/i.test(text),row.id+' case text')
    }
    prose(row.decision,55,310)
    for (const key of keys) {
      const pair=row.cases[key]
      assert(Array.isArray(pair) && pair.length===2,key+' example')
      for (const piece of pair) prose(piece,12,215)
      assert(!inputs.has(pair[0]),key+' repeated example')
      inputs.add(pair[0])
    }
  }
  assert.equal(inputs.size,285)
}

export function loadExamples(root: string) {
  const read = (file:string) => JSON.parse(readFileSync(join(root,file),'utf8'))
  const tickets: Ticket[] = read('graph.json').tickets
  const examples: Example[] = ranges.flatMap(range => {
    const part = read('launch/cases/'+range+'.json')
    assert.equal(part.length,13,range)
    return part
  })
  validate(examples,tickets)
  return {tickets, examples}
}

// Scope each capacity replay to one existing caller. Simulate other owners.
export const capacityChecks: Record<string, string> = {
  'V1-13-A': 'A cooperative tool limit cannot satisfy a request for enforced limits across the worker tree.',
  'V1-13-C': 'Keep the build reservation until the last helper exits. Release it once and keep the resident session accounted for.',
  'V1-20-B': 'Distinguish a tool that can wait from a session that can continue independent work and receive a wake event.',
  'V1-28-A': 'With 7 GiB available, 1 GiB protected and 4 GiB promised but still unmeasured, hold the next 4 GiB test. Allow a 256 MiB scan if its other limits pass.',
  'V1-28-B': 'Identify the execution environment and tighter parent. Windows load average zero is unsupported. Missing optional PSI removes an optimization. Missing required headroom blocks that grant.',
  'V1-28-C': 'Race two projects for one build reservation within existing sessions. Lose the winning reply. Reconcile once without consuming another session or blocking a light review.',
  'V1-28-D': 'Cancel a queued build and lose the launcher of a running build. Keep its grant through helper exit, wake one eligible waiter and recheck the input revision.',
  'V1-30-A': 'A full build resource excludes a new compile while a funded review can still fit on that machine. Explain each decision separately.',
  'V1-30-C': 'A has more session slots but only B can build. Rank only eligible hosts. A build pinned to A waits and an independent review may use A.',
  'V1-31-A': 'Replay one wait transition from two readers. Preserve one event with its scope, limiting resource, age and reason. Keep command text private.',
  'V1-33-C': 'A resident session waiting for a test still occupies its slot. Separate build wait from eligible free time and leave missing coverage unknown.',
  'V1-38-A': 'Two projects report one host with session room and no build room. Advertise supported controls and age once. A stale observation cannot authorize work.',
  'V1-39-A': 'Show the reason and age for a queued test without marking its session paused or adding two views of the same host capacity.',
  'V1-62-B': 'Hold session count fixed when comparing build width. Reject a comparison across different caches, power modes or workload mixes.'
}
