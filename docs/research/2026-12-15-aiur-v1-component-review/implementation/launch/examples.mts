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

export function loadExamples(root: string, sourceTickets?: Ticket[]) {
  const read = (file:string) => JSON.parse(readFileSync(join(root,file),'utf8'))
  const tickets: Ticket[] = sourceTickets ?? read('graph.json').tickets
  const examples: Example[] = ranges.flatMap(range => {
    const part = read('launch/cases/'+range+'.json')
    assert.equal(part.length,13,range)
    return part
  })
  validate(examples,tickets)
  return {tickets, examples}
}

// Reuse the existing brief examples at the relevant sections of the prompt guide.
export const intakeSections: Record<string, string> = {
  'V1-20-A': 'Receive', 'V1-20-B': 'Receive', 'V1-42-B': 'Understand',
  'V1-42-D': 'Verify', 'V1-60-C': 'Receive'
}

// One planning note per participant. These are proposed boundaries, not package dependencies.
export const impactNotes: Record<string, string> = {
  'BO-09': 'Supply every independent hold and the current satisfaction of each prerequisite per step. Build Order needs to distinguish independent ways to resume from one step with several prerequisites.',
  'BO-28': 'Enforce the chosen operation’s resource limits. Receive the selection from Scheduler without reading the graph or computing ticket scores.',
  'BO-29': 'Keep operator order and effort shares separate from dependency impact. A new count never edits a queue or its weights.',
  'BO-30': 'Consume the optional result of Build Order’s ticketImpact(snapshot). Compare counts only after urgency and service rules. Missing or mismatched evidence preserves ordinary order. Never recount dependencies here.',
  'BO-40': 'Own the proposed pure TypeScript function ticketImpact(snapshot). Return one revision and counts by scoped ticket generation and release milestone, or unavailable. Extending #9212 beyond structural analysis needs a scope amendment.',
  'BO-58': 'Display the authorized Build Order count for its revision. Filtering the board must not change the count. Hide unavailable or restricted evidence and never recount visible links.'
}

// Use these as variants of existing cases. They add no new service, policy or review stage.
export const harnessChecks: Record<string, string> = {
  'V1-01-B': 'Require read-only tools. Simulate an inherited remote writer. Even with correct guides, restrict and confirm permissions before disclosure on open and resume or return unsupported with zero turns.',
  'V1-01-C': 'A second machine can read status only. Recover the permitted status without returning private prompt text, answers or artifact access. Issue no turn or replacement launch.',
  'V1-01-D': 'Return the correct output and exit, but edit the subject test or add an unrelated file. The independent consumer rejects delivery. Preserve the original evidence.',
  'V1-09-B': 'Two hosts receive one current change request via webhook and sweep. Propose one repair for the eligible writer. Ignore stale notices.',
  'V1-10-A': 'Give a trusted upload job a report saying “passed” for the right artifact and head. Only a trusted check of the approved case can satisfy that requirement.',
  'V1-10-B': 'Read a valid upload receipt and matching bytes from another host. Confirm identity only. Preserve the original producer and kind even when the report claims success.',
  'V1-13-D': 'Use a harmless host-only environment marker. Confirm it reaches neither worker nor helper. A separate checkout alone cannot qualify isolation.',
  'V1-14-B': 'Omit the last review page. Return incompleteEvidence despite a clean author summary. Restore a blocking finding on that page and require its authorized resolution.',
  'V1-14-C': 'A fresh AI review and a resumed writer both recommend approval. Neither supplies required human approval. Keep the existing self-review path when policy permits it.',
  'V1-15-A': 'Request required design sign-off during planning. Only the affected prototype waits.',
  'V1-15-B': 'Confirming a mockup authorizes only that choice at that revision. A changed mockup needs its own decision. The Command never grants permission to release.',
  'V1-15-C': 'Show both previews, the recommendation, the tradeoff and what waits. Viewing a preview or leaving a comment never issues a Command.',
  'V1-24-A': 'A lead suggests high effort. The pinned model supports only the funded medium minimum. Keep medium. Change the minimum to high and require a hold, even on retry.',
  'V1-40-A': 'The lead suggests an audio role, mixing guide and high effort for a cue. Preserve the role as advice alongside the explicit assignment. No suggestion makes a skill mandatory, changes an effort floor or grants tools.',
  'V1-77-A': 'Keep the artifact and green result fixed. Replace the approved checker with a weaker one. Mark the required case unverified until independently checked against the approved rule.'
}

// Scope each capacity replay to one existing caller. Simulate other owners.
export const capacityChecks: Record<string, string> = {
  'V1-09-A': 'A ticket depends on A and B and also has a manual pause. Satisfying A alone, then B, still leaves the pause. The ticket cannot count as newly ready in either comparison. With two independent waiting steps an unheld first step can resume even if the second is paused.',
  'V1-09-C': 'A cancelled prerequisite counts as closed without delivery. Three waiting children stay blocked. A prediction that they would become ready grants no release.',
  'V1-13-A': 'A cooperative tool limit cannot satisfy a request for enforced limits across the worker tree.',
  'V1-13-C': 'Keep the build reservation until the last helper exits. Release it once and keep the resident session accounted for.',
  'V1-20-B': 'Distinguish a tool that can wait from a session that can continue independent work and receive a wake event.',
  'V1-28-A': 'With 7 GiB available, 1 GiB protected and 4 GiB promised but still unmeasured, hold the next 4 GiB test. Allow a 256 MiB scan if its other limits pass.',
  'V1-28-B': 'A healthy child has 39 GiB free but its parent has 1 GiB. Refuse a 4 GiB test. Flag launcher descriptor exhaustion separately from process count. Missing optional PSI or unsupported Windows load cannot prove recovery.',
  'V1-28-C': 'Race two projects for one build reservation within existing sessions. Lose the winning reply. Reconcile once without consuming another session or blocking a light review. A high-impact request that cannot fit still waits. With no free sessions let one invocation fit inside its live parent grant. Reject an expired parent, another boot and a rebinding.',
  'V1-28-D': 'Cancel a queued build and lose the launcher of a running build. Keep its grant through helper exit, wake one eligible waiter and recheck the input revision.',
  'V1-29-A': 'Preview a new order with unchanged effort weights and provider shares. Then change only the weights. Neither preview writes or changes a weekly allowance.',
  'V1-30-A': 'A full build resource excludes a new compile while a funded review can still fit on that machine. Explain each decision separately. Supply impact only from a trusted common snapshot. Fall back to ordinary order if it is stale. Reject duplicate destination routes and inconsistent observations of one shared budget.',
  'V1-30-B': 'At equal urgency with weights 7 and 3, give A first queue position and 100 slot-seconds to B’s 40. B wins. Withdraw B’s demand and let A borrow. Missing service is unknown. Proposed tie change for equally served work only. Give a required step releasing three tickets precedence over one releasing none. Protect the oldest fitting waiter after one pass. For the equal-weight 99 versus 100 slot-ms example, provisionally add 10 slot-ms to each chosen queue and rank again. Expect five starts each on either host order, without writing measured service.',
  'V1-30-C': 'A has more session slots but only B can build. Rank only eligible hosts. A build pinned to A waits and an independent review may use A. Give two valid instances the same last session. Place it once.',
  'V1-30-D': 'Give the fake launcher a preview where service beats queue position. Verify it receives the selected work. Withdraw the host grant before dispatch and require zero launches on that replay. Discard the temporary service charge. On a fresh run let a required test beat a feature for the same permit. Reverse caller arrival and verify the chosen test still gets the only grant.',
  'V1-31-A': 'Replay one wait transition from two readers. Preserve one event with its scope, limiting resource, age and reason. Keep command text private.',
  'V1-33-C': 'One resident session waiting for a test across three polls occupies one slot for one continuous wait. Separate build wait from eligible free time and leave missing coverage unknown.',
  'V1-38-A': 'Two projects report one host with session room and no build room. Report budget, boot, effective limits, observation revision and age. Preserve both routes but count the last slot once. Distinguish step fit from session capacity. A stale observation cannot authorize work.',
  'V1-39-A': 'Show the reason and age for a queued test without marking its session paused or adding two views of the same host capacity.',
  'V1-40-B': 'B and C each depend on A. D depends on both. A scores two. Pause B and A scores one. Repeat the first snapshot with reversed input and recover two. Duplicate edges and suggested order add nothing. Keep structural waves unchanged. In a scoped impact preview, separate steps waiting on H and T let either event resume the ticket. A joint H plus T step gives each zero. Two steps waiting on H count once. Exclude already runnable tickets.',
  'V1-62-B': 'Hold session count fixed when comparing build width. Reject a comparison across different caches, power modes or workload mixes. Challenge the release count with three short branches competing with one long chain and compare verified delivery times.'
}

// One source for the public pages, reviewed briefs and component specifications.
export const methodLabels = {Lean:'Lean model', TLC:'TLA+ model checked by TLC', Kani:'Kani on Rust', Test:'Direct test'}
export type Method = {ticket:string, method:keyof typeof methodLabels, when?:string, rule:string, model:string, assumes:string, how:string, boundary:string}
type Workflow = {ticket:string, check:string}

export function validateWorkflows(rows:Workflow[], tickets:Pick<Ticket,'id'>[]){
  const known = new Set(tickets.map(t=>t.id))
  const seen = new Set<string>()
  for(const {ticket,check} of rows){
    assert(known.has(ticket) && !seen.has(ticket),ticket+' unknown or repeated workflow check')
    assert(typeof check==='string' && check.trim() && !/[<>|\n\r\x60]|\{\{|chatgpt\.com\/c\/|chatgpt\.site/i.test(check), ticket)
    seen.add(ticket)
  }
}

export function loadChecks(root:string, tickets:Pick<Ticket,'id'>[]){
  const read = (name:string) => JSON.parse(readFileSync(join(root,'integration',name+'.json'),'utf8'))
  const methods:Method[] = read('methods')
  const workflows:Workflow[] = read('workflow-choices')
  validateWorkflows(workflows,tickets)
  const handoffs:Workflow[] = read('handoffs')
  validateWorkflows(handoffs,tickets)
  return {methods,workflows,handoffs}
}
