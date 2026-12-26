import { states } from './model.js'

export const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const $ = selector => document.querySelector(selector)
export const $$ = selector => [...document.querySelectorAll(selector)]
export const icons = {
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
export const icon = (name, size=18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]||icons.planned}"/></svg>`
export const status = t => `<span class="state ${t.state}">${icon(t.state,15)}${states[t.state]}${t.percent != null && t.state !== 'done' ? ' '+t.percent+'%' : ''}</span>`
export const label = t => `#${t.n} / ${esc(t.name)} / ${esc(t.title)} / ${states[t.state]}`
export const countDone = a => a.filter(t=>t.state==='done').length
export const rate = a => a.length ? Math.round(1000*countDone(a)/a.length)/10 : 0
export const format = time => new Date(time).toLocaleString('en',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
export const percent = t => t.percent === null ? '' : `<i class="done-line" style="--value:${t.percent}%"></i>`
export const chip = (t,k) => `<button type="button" class="rel ${t.state}" data-pick="${t.n}" title="${label(t)}">${icon(t.state,14)}#${t.n}${k?' '+esc(t.title):''}</button>`
