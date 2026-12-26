import { api, observation, workLinks } from './model.js'

// Public GitHub only. No token, cookies, visitor identity, writes or per-ticket requests.
export async function refresh(plan, original, read = fetch, now = Date.now()) {
  const cutoff = new Date(now).toISOString()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 22000)
  const load = async (path, limit, sinceTime = 0) => {
    const all = [], seen = new Set()
    for (let page = 1; page <= limit; ++page) {
      const res = await read(api + path + '&per_page=100&page=' + page, {
        credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal, cache: 'no-store',
        redirect: 'error', headers: { Accept: 'application/vnd.github+json' }
      })
      if (!res.ok) throw Error([403,429].includes(res.status) ? 'limit' : 'unavailable')
      const items = await res.json()
      if (!Array.isArray(items)) throw Error('invalid')
      for (const item of items) {
        if (!Number.isSafeInteger(item.number) || seen.has(item.number)) throw Error('overlap')
        seen.add(item.number)
        all.push(item)
      }
      if (items.length < 100 || Date.parse(items.at(-1).updated_at) < sinceTime) return all
    }
    throw Error('incomplete')
  }
  try {
    // Re-read a small overlap to include writes during a previous refresh.
    const since = new Date(Math.min(now, Date.parse(original.checked)) - 120000).toISOString()
    const [edits, pulls] = await Promise.all([
      load('/issues?state=all&sort=updated&direction=asc&since=' + encodeURIComponent(since), 12),
      load('/pulls?state=all&base=v1&sort=updated&direction=desc', 8, Date.parse(since))
    ])
    const facts = new Map(original.issues.map(t => [t.n, t]))
    for (const row of edits) {
      const prev = facts.get(row.number)
      if (!prev || row.pull_request) continue
      const change = observation(row)
      if (Date.parse(change.time) >= Date.parse(prev.time)) facts.set(change.n, change)
    }
    if (facts.size !== plan.tickets.length || plan.tickets.some(t => !facts.has(t.n))) throw Error('incomplete')
    // A partial PR page cannot erase the previous links.
    if(pulls.some(p=>!['open','closed'].includes(p.state)||p.base?.ref!=='v1'||!p.head?.ref||
      !Number.isFinite(Date.parse(p.updated_at))))throw Error('invalid')
    const changed = new Set(pulls.map(p => p.number))
    const prs = [...workLinks(plan, pulls), ...original.prs.filter(p => !changed.has(p.number))]
    return { issues: [...facts.values()], prs, checked: cutoff }
  } finally { clearTimeout(timer); controller.abort() }
}
