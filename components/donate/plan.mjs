import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const root = join(import.meta.dirname, '../..')
export const repo = 'aiur-team/aiur'
const plan = join(root, 'docs/research/2026-12-15-aiur-v1-component-review/implementation')
const read = file => JSON.parse(readFileSync(file, 'utf8'))
export const policy = read(join(import.meta.dirname, 'project.json'))

export function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

// Use the existing order and path limits without installing any factory components.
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
      /^components\/[a-z0-9-]+\/(?:[\w-]+\/)*[\w-]+\.(?:mts|ts|js|mjs)$/.test(path),
      'Owner must choose one reviewed source file and a caller.')
    return { issue, caller, title:t.title, id:t.id, rank:order.indexOf(t.id)+1,
      needs:t.depends_on.map(id => issues[id]), files:[path, path.replace(/\.(\w+)$/, '.test.$1')] }
  }).sort((a,b) => a.rank - b.rank)
}

// Only the intersection of a published offer and a live assignment grants work.
export async function assigned(task, user, get, project = policy) {
  const item = await get('issues/' + task.issue)
  requireThat(item.number === task.issue && item.state === 'open' && !item.pull_request &&
    item.title === task.title && !item.locked, 'Issue changed or closed. Check the owner’s latest offer.')
  const labels = item.labels.map(l => l.name.toLowerCase())
  requireThat(labels.includes('donate:open') && !labels.some(l =>
    /^(?:human:|needs-triage|agent:|(?:.*:)?(?:paused?|blocked|hold|on-hold)|model:)/.test(l)),
    'Waiting for the owner to release #' + task.issue + '. Do not edit or claim it.')
  requireThat(item.assignees.length === 1 && item.assignees[0].id === user.id && Number.isSafeInteger(user.id),
    'The owner must assign just you to #' + task.issue + '. Do not start yet.')
  const blocked = await get('issues/' + task.issue + '/dependencies/blocked_by?per_page=100')
  requireThat(Array.isArray(blocked) && blocked.length < 100 && blocked.every(b => b.state === 'closed'),
    'An upstream issue is open or its status is unknown.')
  for (const n of task.needs) {
    const proof = project.accepted[n]
    requireThat(Number.isSafeInteger(proof) && proof > 0, 'The owner has not confirmed delivery of #' + n + '.')
    const [pr, prior] = await Promise.all([get('pulls/' + proof),get('issues/' + n)])
    requireThat(pr.merged && pr.base.ref === 'v1' && prior.state === 'closed' && prior.state_reason === 'completed',
      'Waiting for verified delivery of #' + n + '.')
  }
  const prs = await get('pulls?state=open&base=v1&per_page=100')
  requireThat(Array.isArray(prs) && prs.length < 100 && !prs.some(p =>
    p.head.ref === 'donate/' + task.issue || new RegExp('(?:#|/issues/)' + task.issue + '(?![0-9])').test(p.title + '\n' + p.body)),
    'Check overlapping V1 pull requests with the owner before starting.')
  requireThat(typeof item.updated_at === 'string' && Number.isFinite(Date.parse(item.updated_at)), 'Issue update time missing.')
  return item.updated_at
}

export function expiry(reset, now) {
  const end = Date.parse(reset)
  requireThat(Number.isFinite(end) && new Date(end).toISOString().slice(0, 10) === reset.slice(0, 10), 'Invalid reset time.')
  requireThat(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?Z$/.test(reset) &&
    end > now + 10*60_000 && end <= now + 48*3600_000,
    'Only donate within the final 48 hours, with more than ten minutes until reset. Use the verified UTC reset time.')
  return Math.min(end - 10*60_000, now + 15*60_000)
}
