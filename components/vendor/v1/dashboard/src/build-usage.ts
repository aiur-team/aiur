// V0 build-home/usage-render.js at be8676b3. See build-usage.css for the original licenses.
import type { BuildView } from './build.ts'
import { button, labelled, node } from './build-dom.ts'
import { count, label, panel, type Reader, type Saved } from './build-panel.ts'

type Limit = {
  kind: string, limitId?: string, observedMs: number | null, resetMs: number | null, usedPercent: number | null
  freshness: 'fresh' | 'stale' | 'partial' | 'unknown' | 'missing' | 'conflict'
}
type Account = {
  type: 'api' | 'model', provider: string, alias: string, windows: readonly Limit[]
  /** API accounts only. The saved deadline of a pause that holds every call. Leave it out if none is known. */
  cooldownUntilMs?: number
}

/** One authorized alias per reconciled quota pool. Keep account references, raw usage and credentials on the host. */
export type UsageSample = Saved & { accounts: readonly Account[] }

function left(ms: number) {
  const m = Math.floor(Math.max(0, ms) / 60_000), h = Math.floor(m / 60), d = Math.floor(h / 24)
  if (h < 1) return m + 'm'
  if (d < 1) return h + 'h ' + String(m % 60).padStart(2, '0') + 'm'
  return d + 'd' + (h % 24 ? ' ' + h % 24 + 'h' : '')
}

function age(ms: number) {
  return (ms < 60_000 ? Math.floor(ms / 1000) + 's' : left(ms)) + ' ago'
}

function pause(view: BuildView, { cooldownUntilMs: until }: Account) {
  const seconds = until === undefined ? 0 : Math.ceil((until-view.asOfMs) / 1000)
  if (seconds <= 0) return ''
  // Round up to the unit that left() still shows, so a pause never looks shorter than it is. It shows no minutes after a day.
  const minutes = Math.ceil(seconds / 60), unit = minutes > 24*60 ? 60 : 1
  return 'calls paused · ' + (seconds < 120 ? seconds+'s' : left(Math.ceil(minutes/unit)*unit*60_000)) + ' left'
}

function line(view: BuildView, account: Account, window: Limit) {
  const { observedMs, resetMs, usedPercent, freshness, kind, limitId } = window
  const valid = observedMs !== null && count(observedMs) && observedMs <= view.asOfMs
  const when = valid ? age(view.asOfMs - observedMs) : 'age unknown'
  const ended = resetMs !== null && count(resetMs) && resetMs <= view.asOfMs
  const active = resetMs !== null && count(resetMs) && resetMs >= view.stamp.expiresAtMs
  const reset = freshness === 'missing' ? 'not observed' : ended ? 'window ended' :
    active ? left(resetMs-view.asOfMs) : 'reset unknown'
  const stale = ended || freshness === 'stale'
  const known = (freshness === 'fresh' && active || freshness === 'stale') &&
    valid && usedPercent !== null && Number.isFinite(usedPercent) && usedPercent >= 0
  const pct = known ? Math.max(0, 100-usedPercent) : null
  const status = stale ? 'stale' : known ? 'fresh' : freshness === 'missing' ? 'unavailable' :
    freshness === 'conflict' ? 'conflict' : 'unknown'
  const text = pct === null ? 'unknown' : Number(pct.toFixed(1))+'% left'
  const caption = [account.alias,kind,limitId,status,when].filter(Boolean).join(' · ')
  const row = node('div','ax-ln by'+(stale ? ' stale' : ''))
  row.tabIndex = 0
  row.title = [account.provider, caption, text, active ? 'resets in '+reset : reset, pause(view,account)].filter(Boolean).join(' · ')
  labelled(row,row.title,'img')
  const tone = pct === null ? '' : pct <= 10 ? ' max' : pct <= 20 ? ' hi' : ''
  const bar = node('span','ax-bar'+(pct === null ? ' none' : ''))
  if (pct !== null) {
    const fill = node('i')
    fill.style.width = pct+'%'
    bar.append(fill)
  }
  const interval = /^\d{1,2}[hdmw]$/.test(kind) ? '/'+kind : ''
  const until = active ? reset+interval+' ↻' : reset
  const showKind = account.type === 'api' || account.windows.length > 1
  const compact = [account.alias, showKind ? kind : '', status==='fresh' || status==='unknown' ? '' : status]
    .filter(Boolean).join(' · ')
  row.append(node('span','ax-pc'+tone,text),bar,node('span','ax-rs',until),node('span','ax-acc',caption),
    node('span','ax-short',compact))
  return {row,pct}
}

type Open = Set<Account['type']>
let nextGroup = 0

function group(view: BuildView, accounts: readonly Account[], type: Account['type'], open: Open) {
  const models = type === 'model', title = models ? 'Models' : 'APIs'
  const card = labelled(node('section','ax-uc '+(models?'mdl':'api')),title)
  const rows = node('div','ax-rows2')
  rows.id = 'aiur-usage-'+(++nextGroup)
  const heading = button('ax-uh', title, () => {
    if (!view.current()) return
    if (open.has(type)) open.delete(type)
    else open.add(type)
    heading.setAttribute('aria-expanded',String(open.has(type)))
  })
  heading.setAttribute('aria-controls',rows.id)
  heading.setAttribute('aria-expanded',String(open.has(type)))
  const shown = accounts.filter(a=>a.type===type), groups = Map.groupBy(shown, a=>a.provider)
  const paused = shown.filter(a=>pause(view,a)).length
  heading.append(node('span','',paused ? paused+' of '+shown.length+' '+(shown.length===1?'account':'accounts')+' paused' :
    groups.size+' '+(models?'model':'API')+(groups.size===1?'':'s')))
  for (const [provider, logins] of groups) {
    const row = node('div','ax-r2'), who = node('div','ax-who')
    who.title = provider
    who.dataset.provider = provider
    who.append(node('span','ax-mono',Array.from(provider)[0]),node('b','',provider))
    if (logins.length > 1) who.append(node('span','ax-x','×'+logins.length))
    const lines = node('div','ax-lns')
    const readings = logins.flatMap(account => {
      // An unread login gets one line, even if several requested windows are missing.
      const unseen = !account.windows.length || account.windows.every(w => w.freshness === 'missing')
      if (unseen) return [{account, limit:{ kind:'', observedMs:null, resetMs:null, usedPercent:null, freshness:'missing' as const }}]
      return account.windows.map(limit => ({account,limit}))
    })
    const byWindow = Map.groupBy(readings, r=>r.limit.kind)
    const ordered = [...byWindow.entries()].filter(([name])=>name).flatMap(([,batch])=>batch)
    const windows = [...ordered,...(byWindow.get('') ?? [])].map(r=>line(view,r.account,r.limit))
    if (logins.length > 1) {
      const known = windows.flatMap(w => w.pct === null ? [] : [w.pct])
      const worst = known.length ? Number(Math.min(...known).toFixed(1)) + '% left' : 'unknown'
      const summary = node('span','ax-worst','worst '+worst)
      summary.dataset.provider = provider
      summary.title = 'Lowest last observed balance, including stale readings'
      lines.append(summary)
    }
    for (const account of logins) {
      const hold = pause(view,account)
      if (hold) lines.append(node('span','ax-hold',account.alias+' · '+hold))
    }
    lines.append(...windows.map(w => w.row))
    row.append(who,lines)
    rows.append(row)
  }
  if (!groups.size) rows.append(node('span','ax-no',models?'No models observed':'No APIs observed'))
  card.append(node('div','ax-nh',title),heading,rows)
  return card
}

function unavailable(reason?: string) {
  const area = labelled(node('div','ax-usage locked'),'Usage','status')
  const box = node('div','ax-uc lock')
  box.append(node('div','ax-uh','Usage'),node('p','ax-no',reason==='forbidden'?'Usage locked':'Usage unavailable'))
  area.append(box)
  return area
}

/** Render saved Quota Monitor windows. Grant the projection independently, cap its expiry and never refresh a provider here. */
export function buildUsage(read: Reader<UsageSample | 'forbidden' | 'unavailable'>) {
  const expanded = new WeakMap<AbortSignal,Open>()
  return panel(read)((view, { accounts }) => {
    if (!accounts.every(a => label(a.provider) && label(a.alias) && ['model','api'].includes(a.type) &&
        (a.cooldownUntilMs === undefined || a.type === 'api' && count(a.cooldownUntilMs))))
      return unavailable()
    const area = labelled(node('div','ax-usage lay-rows'),'Usage','group')
    const open = expanded.get(view.lifetime) ?? new Set<Account['type']>()
    expanded.set(view.lifetime,open)
    area.append(group(view,accounts,'api',open),group(view,accounts,'model',open))
    return area
  },unavailable)
}
