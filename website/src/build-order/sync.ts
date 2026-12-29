import {api, capture, observation, workLinks, type Issue, type Plan, type Pull, type Saved} from './model.js'

// Reconstruct only normalized status and public work links. A modified cache
// must never supply labels, destinations or markup to the view.
export function resume(plan:Plan, fallback:Saved, raw:string|null, now=Date.now()):Saved {
  if (!raw) return fallback
  try {
    const {sha, saved} = JSON.parse(raw) as {sha:string, saved:Saved}
    const time = Date.parse(saved.checked)
    if (sha !== plan.sha || !Number.isFinite(time) || time > now || time <= Date.parse(fallback.checked)) return fallback
    const value=normalized(plan,saved)
    if (Object.keys(saved).length===3 && JSON.stringify([value.issues,value.prs])===JSON.stringify([saved.issues,saved.prs])) return value
  } catch { /* A partial or unavailable browser store is optional. */ }
  return fallback
}

export function normalized(plan:Plan, saved:Saved):Saved {
  const value = capture(plan, saved.issues.map(f => ({
    number:f.n, updated_at:f.time, created_at:f.createdAt, closed_at:f.closedAt,
    labels:[...f.tags, ...(f.percent===null ? [] : ['progress:'+f.percent+'%'])],
    state:f.closed ? 'closed':'open', state_reason:f.complete ? 'completed':null
  })), [], saved.checked)
  const ids = new Set(plan.tickets.map(t => t.n)), seen = new Set<string>()
  for (const {n,number,merged,draft} of saved.prs) {
    const key = number+'/'+n
    if (!ids.has(n) || !Number.isSafeInteger(number) || number<=0 || seen.has(key) ||
        typeof merged!=='boolean' || typeof draft!=='boolean') throw Error('invalid link')
    seen.add(key)
    value.prs.push({n, number, merged, draft})
  }
  return value
}

// Public GET only. No credentials, writes or per-ticket requests.
export async function refresh(plan:Plan, original:Saved, read=fetch, clock:number|(()=>number)=Date.now):Promise<Saved> {
  const time = typeof clock === 'function' ? clock : () => clock
  const now = time()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  const since = Math.min(now, Date.parse(original.checked)) - 120000
  const cold = now - since > 3*86400000

  async function page<T extends Issue|Pull>(path:string, index:number, seen:Set<number>):Promise<T[]> {
    const res = await read(api + path + '&per_page=100&page=' + index, {
      credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal, cache: 'no-store',
      redirect: 'error', headers: { Accept: 'application/vnd.github+json' }
    })
    if (!res.ok) throw Error([403,429].includes(res.status) ? 'limit' : 'unavailable')
    const items:T[] = await res.json()
    if (!Array.isArray(items) || items.length>100) throw Error('invalid')
    for (const item of items) {
      if (!Number.isSafeInteger(item.number) || item.number<=0 || seen.has(item.number) ||
          !Number.isFinite(Date.parse(item.updated_at))) throw Error('invalid')
      seen.add(item.number)
    }
    return items
  }

  async function issues() {
    const seen = new Set<number>(), rows:Issue[] = []
    if (!cold) {
      const path = '/issues?state=all&sort=updated&direction=asc&since=' + encodeURIComponent(new Date(since).toISOString())
      for (let i=1; i<=4; i++) {
        const items = await page<Issue>(path,i,seen)
        rows.push(...items)
        if (items.length<100) return rows
      }
      rows.length=0
      seen.clear()
    }
    // A new reader might be months behind. Rebuild from the filed ticket
    // range in creation order instead of replaying an unbounded delta.
    // Issue numbers only *hint* at pages. Require all exact IDs, even if
    // deletions or transfers shifted page boundaries.
    const missing = new Set(plan.tickets.map(t=>t.n))
    const high = Math.ceil(Math.max(...missing)/100)
    for (let i=high; i>0 && i>high-12; --i) {
      const items = await page<Issue>('/issues?state=all&sort=created&direction=asc',i,seen)
      for (const row of items) if (!row.pull_request && missing.delete(row.number)) rows.push(row)
      if (!missing.size) return rows
    }
    throw Error('incomplete')
  }

  async function links() {
    const seen = new Set<number>(), pulls:Pull[] = []
    // Include other bases in deltas so retargeting removes an old V1 link.
    // A cold read replaces the entire set using V1 PRs only.
    const path = '/pulls?state=all&sort=updated&direction=desc' + (cold ? '&base=v1' : '')
    for(let i=1;;i++){
      const items = await page<Pull>(path,i,seen)
      if(items.some(p=>!['open','closed'].includes(p.state)||!p.base?.ref||!p.head?.ref||
        (cold && p.base.ref!=='v1')||(p.merged_at!==null && !Number.isFinite(Date.parse(p.merged_at))))) throw Error('invalid')
      pulls.push(...items)
      if (items.length<100 || (!cold && Date.parse(items.at(-1)!.updated_at)<since)) break
    }
    return [...workLinks(plan, pulls), ...original.prs.filter(p => !cold && !seen.has(p.number))]
  }

  try {
    const [edits,prs] = await Promise.all([issues(),links()])
    const facts = new Map(original.issues.map(t => [t.n,t]))
    for (const row of edits) {
      const prev = facts.get(row.number)
      if (!prev || row.pull_request) continue
      const change = observation(row)
      if (Date.parse(change.time) >= Date.parse(prev.time)) facts.set(change.n,change)
    }
    if (facts.size !== plan.tickets.length || plan.tickets.some(t => !facts.has(t.n))) throw Error('incomplete')
    // A ticket can close while the two feeds are in flight. The next read overlaps by two minutes.
    return { issues:[...facts.values()], prs, checked:new Date(time()).toISOString() }
  } finally { clearTimeout(timer); controller.abort() }
}
