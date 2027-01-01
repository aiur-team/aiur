// Offline planning exercise only. The shipped Scheduler selects, the published queue supplies every rank.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

/** A closed issue has no new rank. Its existing coordination edge still protects the surviving partner. */
export function projectPairs(pairs, open) {
  const conflicts = [], waiting = new Map()
  for (const pair of pairs) {
    assert(Array.isArray(pair) && pair.length === 2 && pair.every(n => Number.isSafeInteger(n) && n > 0))
    const [a,b] = pair
    assert.notEqual(a,b)
    if (open.has(a) && open.has(b)) conflicts.push(pair)
    else if (open.has(a) || open.has(b)) {
      const [active,closed] = open.has(a) ? [a,b] : [b,a]
      waiting.set(active, [...new Set([...(waiting.get(active) ?? []),closed])])
    }
  }
  return {conflicts,waiting}
}

/** Validate a complete REST listing and preserve the old path when a file moves. */
export function observedPaths({files,changed}) {
  assert(Array.isArray(files) && files.length === changed && files.length > 0 && files.length < 100)
  assert.equal(new Set(files.map(f => f.filename)).size, changed)
  const paths = new Set()
  for (const {filename,status,previous_filename:prior} of files) {
    assert(['added','removed','modified','renamed','copied','changed','unchanged'].includes(status))
    assert(typeof filename === 'string' && filename.trim())
    paths.add(filename)
    if (status === 'renamed' || prior !== undefined) {
      assert(typeof prior === 'string' && prior.trim())
      paths.add(prior)
    }
  }
  return [...paths].sort()
}

/** Record only the project relationships and files. A title edit can change a link without changing the commit. */
export async function pullInventory(root, reviews) {
  const { worksOn } = await import(new URL('donate/plan.mjs',root))
  const result = {}
  for (const row of reviews) {
    const { number,head } = row
    assert(Number.isSafeInteger(number) && number > 0 && !Object.hasOwn(result,number))
    assert(typeof head.ref==='string' && head.ref && /^[0-9a-f]{40}$/.test(head.sha))
    const paths = observedPaths(row)
    const tickets = [...worksOn(row)].sort((a,b) => a-b)
    assert(tickets.every(n => Number.isSafeInteger(n) && n > 0))
    result[number] = { sha:head.sha, paths, tickets }
  }
  return result
}

/** Ignore PRs into other branches. Reject a missing or stale observation before planning. */
export function reviewFacts({pulls,pullFiles}) {
  const active = pulls.filter(([,target]) => target==='v1')
  assert.deepEqual(Object.keys(pullFiles).sort(),active.map(([n]) => String(n)).sort())
  return active.map(([number,,head]) => {
    const {sha,paths:files,tickets} = pullFiles[number]
    assert.equal(sha,head,'PR head changed #' + number)
    assert(Array.isArray(tickets) && Array.isArray(files) && files.length)
    return { number,head,files,tickets }
  })
}

/** Retain PR facts even for held tickets without a file approval. A linked scope can block an earlier job. */
export function projectRows(page, scopes, pulls) {
  const linked = new Map()
  for (const {number,head,tickets=[]} of pulls) {
    assert(Array.isArray(tickets) && new Set(tickets).size===tickets.length)
    for (const n of tickets) {
      assert(Number.isSafeInteger(n) && n > 0 && Number.isSafeInteger(number) && number > 0)
      assert(typeof head === 'string' && /^[0-9a-f]{40}$/.test(head),'check linked PR head')
      // Two open PRs both hold the scope. Use one stable reference irrespective of arrival order.
      if (!linked.has(n) || number < linked.get(n).number) linked.set(n,{number,head,action:null,writer:'other'})
    }
  }
  const open = page.order.map(Number).filter(n => !page.holds.includes(String(n)))
  for (const n of open) assert(scopes[n]?.files?.length,'missing approval #' + n)
  const issues = page.order.map(Number).filter(n => open.includes(n) || linked.has(n))
    .map(number => ({number,open:true,clear:open.includes(number) ? true : null,pull:linked.get(number) ?? null}))
  return { open,issues }
}

/** One dry pass using the shipped project reader. Only the independently saved scopes supply the approved jobs. */
export async function projectPass(root,page,scopes,pulls,claims=page.claims ?? []) {
  const { projectHost } = await import(new URL('group-scheduler/examples/project-queue.mts',root))
  const { open,issues } = projectRows(page,scopes,pulls)
  const ids = open.map(n => 'example-' + n)
  const offers = ids.map(optionId => ({
    gateway:'local', optionId, budget:optionId, sampleId:optionId + '-ready', slots:1,
    binding:{service:'peer', tenantRef:'example', projectRef:page.project, connectionRevision:page.base},
    observedMs:1, validUntilMs:2, capabilities:['code'],
  }))
  const keys = issues.map(({number}) => ({number,id:'fixture-' + number,updated:page.taken}))
  const jobs = keys.filter(key => scopes[key.number]?.files?.length).map(key => ({
    ...key, workers:open.includes(key.number) ? ids : [], original:null, operation:'code',
    needs:Object.keys(scopes[key.number].needs).map(Number), scopes:scopes[key.number].files,
  }))
  const receipts = {}
  for (const {number} of jobs) {
    for (const [n,pr] of Object.entries(scopes[number].needs)) {
      if (Object.hasOwn(receipts,n)) assert.equal(receipts[n],pr)
      receipts[n] = pr
    }
  }
  const batch = {
    revision:page.base, offers, jobs,
    observedMs:1, validUntilMs:2, newWork:offers.length,
    issues:issues.map((row,i) => ({...keys[i],...row})),
  }
  const outstanding = claims.map(row => ({workKey:String(row.issue),scopes:row.files}))
  return projectHost([],{
    now:() => 1,
    approved:async () => ({batch,receipts,steps:new Map()}),
    desk:{snapshot:() => ({outstanding})},
    published:async () => ({page,pulls}),
  }).batch()
}

/** Fixed, equally capable offers exercise a single snapshot. Nothing is sent, reserved or started. */
export async function observeCapacity(root, page, scopes, pulls) {
  const { planTeam } = await import(new URL('group-scheduler/examples/maintainers.mts',root))
  const { pickupQueue } = await import(new URL('donate/queue.ts',root))
  assert.equal(page.mode,'planning')
  const contributor = pickupQueue(page)
  assert.deepEqual(contributor.issues,page.order.map(Number))
  const { batch,off } = await projectPass(root,page,scopes,pulls)
  assert.deepEqual([...off],[], 'check the project files and delivery receipts')
  const { jobs,offers } = batch
  const open = jobs.map(job => job.number).filter(n => !page.holds.includes(String(n)))
  if (!open.length) return {count:0, readable:0, selected:[], maintainerOnly:[], waiting:{}}
  const plan = planTeam(batch,[],1)
  assert.equal(plan.problem,undefined)
  const selected = plan.choices.map(choice => choice.number)
  assert.equal(new Set(plan.choices.map(choice => choice.worker)).size, selected.length)
  assert.deepEqual(selected,open.filter(n => selected.includes(n)))
  const canRead = n => {
    const {task,waits} = contributor.find(n)
    if (!task) {
      assert(page.donations[n].ownerAction && waits.includes('A file needs the owner'), 'unreadable #' + n)
      return false
    }
    assert.deepEqual(waits,['Pickup is not open'], 'unrecorded hold on #' + n)
    assert.deepEqual(task.files,page.donations[n].files)
    return true
  }
  const readable = new Set(open.filter(canRead))
  // A second run with the same order and the eligibility supplied by the real contributor reader.
  // Jobs with no eligible worker remain in the batch. Omitting one hides a higher rank from the Scheduler.
  const eligible = planTeam({...batch, jobs:jobs.map(job => readable.has(job.number) ? job : {...job,workers:[]})},[],1)
  assert.equal(eligible.problem,undefined)
  assert(eligible.choices.every(choice => readable.has(choice.number)))
  const first = planTeam({...batch,newWork:1},[],1)
  assert.deepEqual(first.choices.map(choice => choice.number),selected.slice(0,1))
  const reversed = planTeam({...batch,jobs:[...jobs].reverse(),issues:[...batch.issues].reverse()},[],1)
  assert.deepEqual(reversed.choices.map(choice => choice.number),selected)
  const waiting = Object.fromEntries(plan.held.filter(row => open.includes(row.number)).map(row => [row.number,row.reason]))
  for (const n of open) {
    if (selected.includes(n)) assert(!Object.hasOwn(waiting,n))
    else assert(typeof waiting[n] === 'string' && waiting[n].trim(), 'missing Scheduler reason #' + n)
  }
  return {waiting, count:selected.length, readable:eligible.choices.length, selected, maintainerOnly:selected.filter(n => !readable.has(n))}
}

/** Mark the shared plan in place. A file classification never opens pickup. */
export function selectionNote(capacity, n) {
  if (!capacity.selected.includes(n)) return ''
  const files = capacity.maintainerOnly.includes(n) ? 'Maintainer files' : 'Contributor files'
  return '<br>**Parallel** · ' + files
}

/** A local ticket check cannot overrule a wait reported by the shared Scheduler. */
export function workState(capacity, {n,state,who}, format = text => text) {
  const reason = capacity.waiting[n]
  if (reason) return state + ' · **Waiting** · ' + format(reason)
  return state + ' · ' + who + selectionNote(capacity,n)
}

/** Group an existing Scheduler result for display. Do not sort it or choose more work here. */
export function describeBatch(selected, rows) {
  const byId = new Map(rows.map(r => [r.n,r]))
  assert.equal(new Set(selected).size, selected.length)
  let implementations = 0
  const priorities = [0,0,0,0]
  for (const n of selected) {
    const row = byId.get(n)
    assert(row?.available && ['code','check'].includes(row.state), 'check selection #' + n)
    assert([1,2,3,4].includes(row.priority))
    if (row.state === 'code') implementations++
    priorities[row.priority-1]++
  }
  const split = priorities.map((count,i) => 'P' + (i+1) + ' · ' + count).join(' / ')
  return '**Selected work** · Implementation ' + implementations + ' · Integration checks ' +
    (selected.length - implementations) + ' · By priority ' + split
}

/**
 * Lead-only check before publishing a planning snapshot. The caller supplies the current
 * trusted Scheduler reader and the same open desk used for dispatch. Only ticket numbers
 * leave this function. Run inside the lead's decision lock, without sending or storing its input.
 */
export function publicationGaps(page,base,desk,readQueue,projection) {
  assert(page.mode === 'planning' && page.base === base,'check the planning base')
  if (page.claims !== undefined || projection !== undefined) {
    assert(Array.isArray(page.claims) && Array.isArray(projection) &&
      JSON.stringify(page.claims) === JSON.stringify(projection),'check the current public claims')
  }
  const {outstanding} = desk.snapshot()
  assert(Array.isArray(outstanding),'check the desk')
  const claims = [], other = new Set()
  const named = value => typeof value === 'string' && value.trim().length > 0
  for (const {workKey,scopes,status,live} of outstanding) {
    assert(named(workKey) && Array.isArray(scopes) && scopes.length && [...scopes].every(named) &&
      ['reserved','acknowledged','returned'].includes(status) && typeof live === 'boolean','check the outstanding assignments')
    // Even an expired or returned assignment counts. Some assignments have no issue number.
    const issue = Number(workKey)
    if (Number.isSafeInteger(issue) && issue > 0 && String(issue) === workKey) claims.push({issue,files:scopes})
    else for (const file of scopes) other.add(file)
  }
  const view = readQueue({...page,claims},base)
  assert(view && view.revision === page.revision,'check the queue')
  const held = new Set(page.holds)
  return view.order.filter(n => {
    if (held.has(String(n))) return false
    const files = page.donations[n]?.files
    assert(Array.isArray(files) && files.length && [...files].every(named),'check the file scope')
    return view.busy(n,files,'code') || files.some(file => other.has(file))
  })
}

/** Only the public projection from openLead.claims() is a valid addition to a planning snapshot. */
export function checkProjection(page,rows,digest,pickupQueue) {
  assert.equal(page.mode,'planning')
  assert(Array.isArray(rows))
  assert.equal(createHash('sha256').update(JSON.stringify(rows)).digest('hex'),digest,'claim snapshot changed')
  // Use the shipped reader to check the public form. Its planning read deliberately ignores the claims.
  // This transient object has no transport and cannot be written or used to reserve work.
  pickupQueue({...page,mode:'pickup',claims:rows})
  for (const item of rows) {
    assert.deepEqual(Object.keys(item).sort(),['expiresAtMs','files','generation','issue','op','packetDigest'])
    if (!page.order.includes(String(item.issue))) continue // Returned work can outlive a closed ticket.
    assert(page.holds.includes(String(item.issue)),'claim missing a queue hold')
    assert(item.files.every(path => page.donations[item.issue].files.includes(path)),'claimed file missing from scope')
  }
  return rows
}
