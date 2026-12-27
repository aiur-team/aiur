import { kinds, matchesStatus, states, type Ticket } from './model.js'

export const esc = (s:unknown) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
export const $ = <T extends HTMLElement = HTMLElement>(selector:string) => document.querySelector<T>(selector)!
export const $$ = (selector:string) => [...document.querySelectorAll<HTMLElement>(selector)]
const icons: Record<string,string> = {
  build:'M4 5h6v5H4zM14 5h6v5h-6zM4 14h6v5H4zM14 14h6v5h-6z',
  dag:'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
  list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2.3 5.3L21 21',
  sun:'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon:'M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10z',
  full:'M3 9V4h5M3 15v5h5m13-5v5h-5m5-11V4h-5',
  book:'M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1v15',
  refresh:'M20 5v6h-6M4 19v-6h6M4 9A8.4 8.4 0 0 1 20 11M20 15A8.4 8.4 0 0 1 4 13',
  all:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  done:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  blocked:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M6 6l12 12',
  draft:'M6 8v8M4 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M4 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M16 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M18 13v-1m0-3V8m-3-2h-2',
  review:'M6 8v8M4 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M4 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M16 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M18 16V9q0-3-3-3h-2',
  merged:'M6 8v8M4 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M4 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M16 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M6 8q2 10 10 10',
  paused:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9v6m6-6v6',
  rework:'M4 12a8 8 0 1 1 3 6M4 4v8h8',
  feedback:'M4 4h16v13H9l-5 4V4zM8 9h8M8 13h5',
  merging:'M6 5v14M18 5v3a7 7 0 0 1-7 7H6M3 16l3 3 3-3',
  working:'M8 4l12 8-12 8z',
  available:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  waiting:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  deferred:'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4M12 15v2',
  planned:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
  close:'M6 6l12 12M6 18 18 6',
  copy:'M8 8h12v13H8zM4 16H3V3h12v1',
  minus:'M6 12h12',plus:'M6 12h12M12 6v12',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  path:'M5 7a2 2 0 1 1 4 0 2 2 0 1 1-4 0M15 17a2 2 0 1 1 4 0 2 2 0 1 1-4 0M9 7h8a2.5 2.5 0 1 1 0 5H7a2.5 2.5 0 0 0 0 5h8',
  pin:'M9 3h9l-1 8 3 4H5l4-4zM12 15v6',
}
export const icon = (name:string, size=18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name === "landed" ? "merged" : name]||icons.planned}"/></svg>`
const stateText = (t:Ticket) => t.alsoPaused ? 'Blocked and paused' : states[t.state]
export function status(t:Ticket){
  const progress=t.percent != null && t.state!=='done' ? ' '+t.percent+'%' : ''
  if(t.alsoPaused)return `<span class="state blocked" style="display:grid;grid-template-columns:auto 1fr;row-gap:.1rem">
    ${icon('blocked',15)}<span>${states.blocked}<span class="sr"> and </span></span>
    ${icon('paused',15)}<span>${states.paused}${progress}</span>
  </span>`
  return `<span class="state ${t.state}">${icon(t.state,15)}${stateText(t)}${progress}</span>`
}
export const label = (t:Ticket) => `#${t.n} / ${esc(t.name)} / ${esc(t.title)} / ${stateText(t)}`
export const countDone = (a:Ticket[]) => a.filter(t=>t.state==='done').length
export const rate = (a:Ticket[]) => a.length ? Math.round(1000*countDone(a)/a.length)/10 : 0

export const filters = {...states,held:'On hold',recheck:'Complete with unfinished prerequisites'}

/** Each total covers the full plan, including after a reader narrows the visible tickets. */
export function kindChoices(data:Ticket[]){
  return Object.entries(kinds).map(([kind,label])=>{
    const tickets=data.filter(t=>t.kind===kind)
    if(!tickets.length)return ''
    const done=countDone(tickets)
    return `<button data-kind="${kind}" aria-pressed="false" aria-label="${label}, ${done} of ${tickets.length} complete">
      <span>${label}</span><i aria-hidden="true" style="--share:${rate(tickets)}%"></i><b>${done}/${tickets.length}</b></button>`
  }).join('')
}

/** Keep the overview totals disjoint while allowing intersecting filters in the menu. */
export function statusChoices(data:Ticket[]){
  const overlap=data.some(t=>t.alsoPaused)
  const count=(s:string)=>data.filter(t=>matchesStatus(t,s)).length
  const options:string[]=[], buttons:string[]=[]
  for(const [key,label] of Object.entries(filters)){
    const n=count(key)
    const hide=key==='held'&&!overlap
    if(!n&&key!=='recheck')continue
    options.push(`<option value="${key}"${hide?' hidden':''}>${key==='recheck'?'Recheck':label} (${n})</option>`)
    if(hide||key==='done'||key==='recheck'||(overlap&&(key==='blocked'||key==='paused')))continue
    const tone=key==='held'?'blocked':key
    const title=n>1&&key==='draft'?'Draft PRs':n>1&&key==='review'?'PRs open':label
    buttons.push(`<button class="stat ${tone}" data-status="${key}">${icon(tone,15)}<b>${n}</b> ${title}</button>`)
  }
  return {options:options.join(''),buttons:buttons.join(''),recheck:count('recheck'),deferred:count('deferred')}
}

function related(title:string, tickets:Ticket[]){
  if(!tickets.length)return ''
  const links=tickets.map(t=>
    `<button data-pick="${t.n}" class="${t.state}">${icon(t.state,15)}<small>#${t.n}</small><span>${esc(t.title)}</span><span class="sr">${stateText(t)}</span></button>`)
  return `<section><h3>${title} <small>${tickets.length}</small></h3><div class="rel-list">${links.join('')}</div></section>`
}

/** Show remaining inputs without treating a cleared dependency as permission to start. */
export function ticketRelations(t:Ticket, by:ReadonlyMap<number,Ticket>){
  const lookup=(n:number)=>by.get(n)!
  const missing=t.state==='waiting' ? t.need.filter(n=>lookup(n).state!=='done') : t.unfinished
  const inputs=t.need.filter(n=>!missing.includes(n))
  const sole:Ticket[]=[], other:Ticket[]=[]
  for(const child of t.next.map(lookup)){
    if(t.state!=='done' && t.state!=='unknown' && child.state==='waiting' && child.done+1===child.need.length){
      sole.push(child)
    }else other.push(child)
  }
  return related('Unfinished prerequisites',missing.map(lookup))+
    related(inputs.length<t.need.length?'Other direct inputs':'Depends on',inputs.map(lookup))+
    related(`Waiting only on #${t.n}`,sole)+
    related(sole.length?'Other direct dependents':'Direct dependents',other)
}

export const format = (time:string|number|undefined) => time===undefined ? "unknown" : new Date(time).toLocaleString('en',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
export const percent = (t:Ticket) => t.percent === null ? '' : `<i class="done-line" style="--value:${t.percent}%"></i>`
export const chip = (t:Ticket,k=false) => `<button type="button" class="rel ${t.state}" data-pick="${t.n}" title="${label(t)}">${icon(t.state,14)}#${t.n}${k?' '+esc(t.title):''}</button>`
