import { allowedPaths } from '../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/allowed-paths.mjs'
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

/** List reviewed scopes and their file limits in build order, independent of current GitHub availability. */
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

/** Keep the historical offer list intact. Only trusted project policy can add a one-file follow-up. */
export function reviewedOffers(project = policy) {
  const originals = offers(project)
  const { issues } = read(join(plan,'tracker.json'))
  const known = new Set(Object.values(issues))
  const paths = new Set(originals.flatMap(task=>task.files))
  const extra = (project.followUps ?? []).map(({issue,title,caller,needs,file}) => {
    requireThat(Number.isSafeInteger(issue) && issue > 0 && !known.has(issue) &&
      typeof title === 'string' && title.trim() && typeof caller === 'string' && caller.trim() &&
      Array.isArray(needs) && needs.length && new Set(needs).size === needs.length &&
      needs.every(n=>Object.values(issues).includes(n) && Number.isSafeInteger(project.accepted?.[n])) &&
      typeof file === 'string' && /^components\/[a-z0-9-]+\/(?:examples\/[\w-]+\.md|test\/[\w-]+\.test\.ts)$/.test(file) &&
      !paths.has(file), 'Check the approved follow-up and exact file.')
    paths.add(file)
    known.add(issue)
    return {issue,title,caller,needs,files:[file],brief:needs.at(-1)}
  })
  return [...originals,...extra]
}

function released(item, task) {
  if (!item || item.number !== task.issue || item.state !== 'open' || item.pull_request ||
      item.title !== task.title || item.locked !== false || !Array.isArray(item.assignees)) return false
  const labels = item.labels.map(l => l.name.toLowerCase())
  return labels.includes('donate:open') && !labels.some(l =>
    /^(?:human:|needs-triage|agent:|(?:.*:)?(?:paused?|blocked|hold|on-hold)|model:)/.test(l))
}

/** Read the only valid live GitHub priority. @internal */
export function priority(item) {
  const tags = item.labels.filter(l => l.name.startsWith('priority:'))
  if (tags.length !== 1 || !/^priority:[1-9]\d?$/.test(tags[0].name)) return
  return Number(tags[0].name.slice(9))
}

async function pending(get, currentPR) {
  const prs = await get('pulls?state=open&base=v1&per_page=100')
  requireThat(Array.isArray(prs) && prs.length < 100, 'Incomplete pull request coverage.')
  const others = prs.filter(p=>!currentPR || p.number!==currentPR)
  const files = new Set()
  let checked = false
  return async task => {
    if (others.some(p=>p.head.ref==='donate/'+task.issue ||
        new RegExp('(?:#|/issues/)'+task.issue+'(?![0-9])').test(p.title+'\n'+p.body))) return true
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
    return task.files.some(f=>files.has(f))
  }
}

async function unblocked(task, get, project) {
  // A long gated queue must not cost a live lookup per unaccepted prerequisite.
  if (!task.needs.every(n => Number.isSafeInteger(project.accepted?.[n]) && project.accepted[n] > 0)) return false
  const blocked = await get('issues/' + task.issue + '/dependencies/blocked_by?per_page=100')
  if (!Array.isArray(blocked) || blocked.length >= 100 || !blocked.every(b => b.state === 'closed')) return false
  for (const n of task.needs) {
    const proof = project.accepted[n]
    const [pr, prior] = await Promise.all([get('pulls/' + proof),get('issues/' + n)])
    if (!pr.merged || pr.base.ref !== 'v1' || prior.state !== 'closed' || prior.state_reason !== 'completed') return false
  }
  return true
}

/**
 * Find eligible work in the reviewed Build Queue. The saved order narrows live offers.
 * @returns A candidate for a live recheck, or undefined if none is available.
 */
export async function nextOffer(user, get, project = policy, order) {
  requireThat(Number.isSafeInteger(user.id), 'Confirm your GitHub login.')
  const page = await get('issues?state=open&labels=donate%3Aopen&per_page=100')
  requireThat(Array.isArray(page) && page.length < 100, 'Incomplete offer list. Check GitHub.')
  const tasks = reviewedOffers(project)
  requireThat(order, 'A current Build Queue is required.')
  const queue = pickupQueue(order)
  const available = tasks.map(task => ({task, item:page.find(i => i.number === task.issue)}))
    .filter(({item,task}) => released(item,task) && priority(item) && !item.assignees.some(a=>a.id!==user.id))
    .map(({task,item})=>({task,item,position:queue.position(task,priority(item))}))
    .filter(({position})=>position)
    .sort((a,b) => a.position-b.position)
  if (!available.length) return
  const overlaps = await pending(get)
  let fallback
  for (const {task,item,position} of available) {
    if (await overlaps(task) || !await unblocked(task,get,project)) continue
    const result = {task,position,priority:priority(item),revision:queue.revision}
    // Prefer an equally available issue without a recent start. A comment alone
    // must never let a stranger reserve a whole project or deny others access.
    if (item.comments === 0 || !(await recentStarts(task,get))?.length) return result
    fallback ??= {...result,recent:true}
  }
  return fallback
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
  const overlaps = await pending(get,currentPR)
  requireThat(!await overlaps(task), 'Check overlapping V1 pull requests with the owner before starting.')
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
