import { allowedPaths } from '../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/allowed-paths.mjs'
import { planTeam } from '../group-scheduler/examples/maintainers.mts'
import { recentStarts } from './notice.mjs'
import { pickupQueue } from './queue.ts'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

/** Resolve local offer data relative to this checkout. @internal */
export const root = join(import.meta.dirname, '../..')
/** The only GitHub repository targeted by this reference helper. @internal */
export const repo = 'aiur-team/aiur'
const plan = join(root, 'docs/research/2026-12-15-aiur-v1-component-review/implementation')
const read = file => JSON.parse(readFileSync(file, 'utf8'))
/** Local project settings and reviewed scope. Each offer still needs live authorization. */
export const policy = {
  ...read(join(import.meta.dirname, 'project.json')),
  work: read(join(plan, 'launch/donate-scopes.json'))
}

/** Stop on a failed precondition with a caller-provided public message. @internal */
export function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

/** List the scopes reviewed for the first quarter, in build order. This record offers nothing. The queue does. */
export function offers(project = policy) {
  const order = read(join(plan, 'launch/order.json')).flatMap(block => block.tickets)
  const { tickets } = read(join(plan, 'graph.json'))
  const { issues } = read(join(plan, 'tracker.json'))
  const allowed = new Set(project.work.map(w => w.issue))
  requireThat(allowed.size === project.work.length, 'Duplicate owner offer.')
  return project.work.map(({issue, caller}) => {
    const t = tickets.find(t => issues[t.id] === issue)
    const path = t?.owner_paths[0]
    requireThat(t && order.includes(t.id) && caller?.trim() && t.owner_paths.length === 1 &&
      /^components\/[a-z0-9-]+\/(?:[\w-]+\/)*[\w-]+(?:\.(?:test|spec))?\.(?:mts|ts|js|mjs|md|json)$/.test(path),
      'Owner must choose one reviewed path and a caller.')
    return { issue, caller, title:t.title, id:t.id, rank:order.indexOf(t.id)+1,
      needs:t.depends_on.map(id => issues[id]), files:[...allowedPaths(t)] }
  }).sort((a,b) => a.rank - b.rank)
}

/** Find the reviewed packet of an original ticket. A follow-up has none. */
function packet(issue) {
  const { tickets } = read(join(plan,'graph.json'))
  const { issues } = read(join(plan,'tracker.json'))
  const known = new Set(Object.values(issues))
  const ticket = tickets.find(t => issues[t.id] === issue)
  return { known, original:ticket && { files:new Set(allowedPaths(ticket)), needs:ticket.depends_on.map(id=>issues[id]) } }
}

/**
 * Read every queued ticket as one bounded unit. Nothing is listed or invited by hand here.
 * An original ticket keeps its reviewed files and prerequisites, whatever the queue says.
 */
export function units(page) {
  const queue = pickupQueue(page)
  function find(issue, own) {
    const unit = queue.find(issue,own)
    if (!unit?.task) return unit
    const { known, original } = packet(issue)
    if (original && !unit.task.files.every(f=>original.files.has(f))) unit.waits.push('Files outside its reviewed packet')
    // Our own agents follow these guides. Only a reviewed packet can open one.
    if (!original && unit.task.files.some(f=>/\/SKILL\.md$/i.test(f))) unit.waits.push('A skill file needs the owner')
    const needs = [...new Set([...unit.task.needs,...original?.needs ?? []])]
    const brief = original ? issue : needs.findLast(n=>known.has(n))
    return {...unit,task:{...unit.task,needs,brief}}
  }
  return {...queue,find}
}

/**
 * Require a free ticket in the queue and the same priority on GitHub.
 * @param own - The caller's confirmed operation, if any.
 */
export async function free(queue, issue, get, own) {
  const unit = queue.find(issue,own)
  requireThat(unit, 'This ticket is not in the Build Queue.')
  requireThat(!unit.waits.length && unit.task, 'Waiting in the Build Queue. ' + unit.waits.join('. ') + '.')
  requireThat(priority(await get('issues/'+issue)) === unit.priority, 'The ticket and the Build Queue have different priorities.')
  return unit
}

/** Name the first live fact on GitHub that holds this ticket. */
function unreleased(item, task) {
  if (!item || item.number !== task.issue || item.pull_request || !Array.isArray(item.assignees)) return 'cannot be read'
  if (item.state !== 'open') return 'is closed'
  if (item.title !== task.title) return 'has another title than the queue'
  if (item.locked !== false) return 'is locked'
  const labels = item.labels.map(l => l.name.toLowerCase())
  const hold = labels.find(l => /^(?:human:|needs-triage|agent:|(?:.*:)?(?:paused?|blocked|hold|on-hold)|model:)/.test(l))
  if (hold) return 'has the label ' + hold
  if (!labels.includes('donate:open')) return 'is not open to donors'
}
const released = (item, task) => !unreleased(item, task)

/** Read the only valid live GitHub priority. @internal */
export function priority(item) {
  const tags = item.labels.filter(l => l.name.startsWith('priority:'))
  if (tags.length !== 1 || !/^priority:[1-9]\d?$/.test(tags[0].name)) return
  return Number(tags[0].name.slice(9))
}

const ticket = /(?:https:\/\/github\.com\/aiur-team\/aiur\/issues\/|(?:aiur-team\/aiur)?#)([1-9]\d{0,8})(?!\d)/g
const links = String.raw`\b(?:refs?|references?|advances?|addresses|completes?|delivers?|work for|parts?(?: [\w,]+){0,4} of|implements?|continues?|clos(?:e|es|ed)|fix(?:es|ed)?|resolv(?:e|es|ed))[\s:-]*`
const before = new RegExp(links + String.raw`(?:(?:issues?|tickets?)\s+)?(?:\[[^\]]*\]?\(?)?$`, 'i')
const opens = new RegExp(links + '$', 'i')
const first = /^\s*(?:(?:[-+]|\d{1,3}[.)])\s+(?:\[[ x]?\]\s+)?)?\[?$/i

/**
 * The tickets that a pull request works on. Its branch, its title or a linking word says so, also for a list.
 * A mention as background is no work on a ticket. Anyone can write this text, so each step looks at a short piece only.
 */
export function worksOn({ head, title, body }) {
  const found = [...(head.ref.match(/^(?:donate|aiur)\/(\d+)(?:-|$)/)?.slice(1) ?? []), ...[...(title ?? '').matchAll(ticket)].map(([,n]) => n)]
  // A linking word or an unfinished list can end one line and continue on the next.
  let open = false
  for (const raw of (body ?? '').split('\n')) {
    const line = raw.replace(/^(\s*)\*(?=\s)/,'$1-').replace(/[*_<>`]/g,'')
    let end = 0, linked = false
    for (const match of line.matchAll(ticket)) {
      const gap = line.slice(end, match.index), near = gap.slice(-120)
      const joined = linked && gap.length <= 120 && /^(?:[\s,;&+()[\]:-]|and\b)*$/i.test(gap.replace(/\([^()]*\)/g,' '))
      linked = joined || before.test(near) || (open && !end && first.test(gap.slice(0,120)))
      if (linked) found.push(match[1])
      end = match.index + match[0].length
    }
    if (line.trim()) open = opens.test(line.slice(-120)) || (open && /^\s*(?:[-+]|\d{1,3}[.)])\s/.test(line)) ||
      (linked && line.length-end < 20 && /^[\s)]*(?:,|;|&|and)+\s*$/i.test(line.slice(end)))
  }
  return new Set(found.map(Number))
}

async function pending(get, currentPR) {
  const prs = await get('pulls?state=open&base=v1&per_page=100')
  requireThat(Array.isArray(prs) && prs.length < 100, 'Incomplete pull request coverage.')
  const others = prs.filter(p=>!currentPR || p.number!==currentPR)
  const files = new Set()
  let checked = false
  const work = others.map(pr=>({pr,tickets:worksOn(pr)}))
  /** The open pull request that works on this ticket. */
  const named = issue => work.find(({tickets})=>tickets.has(issue))?.pr
  /** The files of this task that any other open pull request changes. */
  async function shared(task) {
    if (!checked) for (const pr of others) {
      requireThat(Number.isSafeInteger(pr.number) && pr.number > 0 && !!pr.head.sha, 'Incomplete pull request identity.')
      const page = await get('pulls/'+pr.number+'/files?per_page=100')
      requireThat(Array.isArray(page) && page.length > 0 && page.length < 100 &&
        page.every(f=>typeof f.filename==='string' && f.filename &&
          (f.status!=='renamed' || f.previous_filename)), 'Incomplete pull request files.')
      for (const file of page) {
        files.add(file.filename)
        if (file.previous_filename) files.add(file.previous_filename)
      }
      const latest = await get('pulls/'+pr.number)
      requireThat(latest.head?.sha===pr.head.sha, 'Pull request changed during pickup.')
    }
    checked = true
    return task.files.filter(f=>files.has(f))
  }
  return { named, shared }
}

async function unblocked(task, get, project) {
  // A long gated queue must not cost a live lookup per unaccepted prerequisite.
  const proofs = {...task.proofs,...project.accepted}
  if (!task.needs.every(n => Number.isSafeInteger(proofs[n]) && proofs[n] > 0)) return false
  const blocked = await get('issues/' + task.issue + '/dependencies/blocked_by?per_page=100')
  if (!Array.isArray(blocked) || blocked.length >= 100 || !blocked.every(b => b.state === 'closed')) return false
  for (const n of task.needs) {
    const [pr, prior] = await Promise.all([get('pulls/' + proofs[n]),get('issues/' + n)])
    if (!pr.merged || pr.base.ref !== 'v1' || prior.state !== 'closed' || prior.state_reason !== 'completed') return false
  }
  return true
}

// One donor as the Scheduler sees them. Their allowance, model and consent stay with their own checks.
const donor = 'donor'
function worker(connectionRevision, observedMs) {
  return { gateway:'github',optionId:donor,budget:donor,sampleId:'now',slots:1,observedMs,validUntilMs:observedMs+1,capabilities:['code'],
    binding:{service:'github',tenantRef:donor,projectRef:'aiur',connectionRevision} }
}

/**
 * The files that the page names for a ticket, also if it is held or only the owner may edit it. The Scheduler keeps
 * these files for an open pull request of the ticket. Without a usable name the ticket stands for itself.
 */
function scopes(page, issue) {
  const files = page.donations[issue]?.files, usable = file => typeof file==='string' && !!file.trim() && !/[\\\0]/.test(file) &&
    file.split('/').every(part => part && part!=='.' && part!=='..')
  const named = Array.isArray(files) ? files.filter(usable) : []
  return named.length ? named : ['ticket-'+issue]
}

/**
 * Ask the Scheduler for this donor's next ticket, by the same choice as for an internal worker. Donate only supplies
 * the live facts, in queue order, until the Scheduler takes one. A ticket that no donor may edit has no worker.
 * The donor's command and the lead's decision both call this.
 * @param skipped - Receives each ticket that only somebody's current work or GitHub holds. A reason names the latter.
 * @param occupied - Files in use by work that has no ticket. Only the lead knows them.
 * @returns A candidate for a live recheck, or undefined if none is available.
 */
export async function nextOffer(user, get, project, page, skipped = [], occupied = []) {
  requireThat(Number.isSafeInteger(user.id), 'Confirm your GitHub login.')
  const queue = units(page)
  const open = await pending(get)
  // Every ticket and its files count from the start, because a later one with an open pull request can hold an earlier one.
  // Live facts are still read only for the tickets before the choice.
  const issues = queue.issues.map(number => {
    const pr = open.named(number)
    return {number,id:String(number),updated:'now',open:true,clear:null,pull:pr ? {number:pr.number,head:pr.head.sha,action:null,writer:'other'} : null}
  })
  const jobs = issues.map(({number,id,updated}) => ({number,original:null,id,updated,operation:'code',needs:[],workers:[],scopes:scopes(page,number)}))
  const claimed = [...occupied]
  for (const [i,fact] of issues.entries()) {
    const issue = fact.number, standing = queue.find(issue), { task } = standing
    if (standing.busy) skipped.push({issue})
    if (standing.waits.length) continue
    jobs[i].workers.push(donor)
    const item = await get('issues/'+issue)
    const skip = reason => { skipped.push({issue,reason}) }
    // One outdated ticket holds only itself. Another free ticket can still go ahead.
    const reason = unreleased(item,task)
    if (reason) { skip(reason); continue }
    if (priority(item) !== standing.priority) { skip('has another priority there than in the queue'); continue }
    if (item.assignees.some(a=>a.id!==user.id)) { skip(); continue }
    if (!fact.pull) claimed.push(...await open.shared(task))
    fact.clear = true
    const now = Date.now()
    const plan = planTeam({revision:page.base,observedMs:now,validUntilMs:now+1,newWork:1,checked:[],claimed,queue:page,
      offers:[worker(page.base,now)],jobs,issues},[],now)
    requireThat(!plan.problem, 'The Scheduler cannot use this Build Queue. Refresh the published order.')
    if (plan.choices[0]?.number !== issue) {
      const partner = /^must follow #\d+$/.exec(plan.held.find(row=>row.number===issue)?.reason)
      skip(partner ? partner[0]+', which has an open pull request' : undefined)
      continue
    }
    if (!await unblocked(task,get,project)) {
      fact.clear = false
      skip('has an open blocker or an unproven prerequisite')
      continue
    }
    // A start note informs the next person. It never changes the order, so nobody can defer a ticket with a comment.
    const recent = item.comments !== 0 && !!(await recentStarts(task,get))?.length
    return {...standing,revision:queue.revision,...(recent && {recent})}
  }
}

/**
 * Recheck the issue, prerequisites and overlapping pull requests.
 * @param currentPR - Exclude this draft only when revising existing work.
 * @returns A digest of the issue body and labels for detecting later edits.
 */
export async function eligible(task, user, get, project = policy, currentPR) {
  const item = await get('issues/' + task.issue)
  requireThat(released(item,task) && priority(item),
    'Waiting for the owner to release #' + task.issue + '. Do not edit it.')
  requireThat(Number.isSafeInteger(user.id) && user.id>0, 'Confirm your GitHub login.')
  requireThat(!item.assignees.some(a=>a.id!==user.id), 'This issue is already assigned elsewhere. Try next.')
  requireThat(await unblocked(task,get,project), 'Open upstream issue or unconfirmed prerequisite delivery.')
  const open = await pending(get,currentPR)
  requireThat(!open.named(task.issue) && !(await open.shared(task)).length, 'Check overlapping V1 pull requests with the owner before starting.')
  requireThat(typeof item.updated_at === 'string' && Number.isFinite(Date.parse(item.updated_at)), 'Issue update time missing.')
  // Posting our own comment changes updated_at. Bind the reviewed issue text and
  // labels instead. The live title, blockers and PRs are checked above.
  return createHash('sha256').update(JSON.stringify([item.body, item.labels.map(l=>l.name).sort()])).digest('hex')
}

/**
 * Bound an eligible session by both the local cutoff and the reset buffer.
 * @param reset - Subscription reset in UTC.
 * @returns A Unix timestamp in milliseconds. Eligibility still depends on the allowance schedule.
 */
export function expiry(reset, now) {
  const end = Date.parse(reset)
  requireThat(Number.isFinite(end) && new Date(end).toISOString().slice(0, 10) === reset.slice(0, 10), 'Invalid reset time.')
  requireThat(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?Z$/.test(reset) &&
    Number.isSafeInteger(now) && end > now + 10*60_000,
    'Use the verified UTC reset time with more than ten minutes left.')
  return Math.min(end - 10*60_000, now + 15*60_000)
}
