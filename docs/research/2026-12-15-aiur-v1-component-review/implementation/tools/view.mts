// Offline review artifact. Keep the full plan and every link usable without JavaScript.
type Ticket = {
  id: string, component: string, title: string, lane: string, phase: number,
  depends_on: string[], gates: string[], tracker: number | null,
  complexity: number, owner_paths: string[], feature: string
}
type Graph = {
  tickets: Ticket[], capstone: string, critical_path: string[], plan_version: string,
  product_features: {slug: string, label: string, ticket_ids: string[]}[]
}

const escapeText = (s: string | number) => String(s).replace(/[\r\n]+/g, ' ')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const unique = (items: string[]) => [...new Set(items)].sort()
const options = (items: string[]) => items.map(item => `<option>${escapeText(item)}</option>`).join('')

export function renderView(graph: Graph, renamed: ReadonlyMap<string,string>) {
  const tickets = [...graph.tickets].sort((a, b) => a.phase - b.phase || a.id.localeCompare(b.id, 'en'))
  const byId = new Map(tickets.map(t => [t.id, t]))
  const path = new Set(graph.critical_path)
  const waves = new Map<number, Ticket[]>()
  const labels = new Map<string, string>()
  for (const f of graph.product_features) {
    labels.set(f.slug, f.label)
    for (const id of f.ticket_ids) labels.set(id, f.label)
  }
  const feature = (t: Ticket) => labels.get(t.id) ?? labels.get(t.feature) ?? t.feature
  for (const ticket of tickets) {
    if (!waves.has(ticket.phase)) waves.set(ticket.phase, [])
    waves.get(ticket.phase)!.push(ticket)
  }
  const lanes = unique(tickets.map(t => t.lane))
  const peak = Math.max(1, ...Array.from(waves.values(), wave => wave.length))
  const jump = (id: string) => {
    const title = byId.get(id)?.title
    return `<a class="jump" href="#${encodeURIComponent(id)}" title="${escapeText(title ?? id)}">${escapeText(id)}</a>`
  }
  const chart = [...waves].map(([n, rows]) =>
    `<a href="#${encodeURIComponent(rows[0].id)}" aria-label="Wave ${n}, ${rows.length} tickets"><b>${rows.length}</b><span style="height:${Math.max(3, Math.round(72 * rows.length / peak))}px"></span>W${n}</a>`
  ).join('')

  function row(t: Ticket) {
    const issue = t.tracker === null ? '' :
      `<a href="https://github.com/aiur-team/aiur/issues/${Number(t.tracker)}">#${Number(t.tracker)}</a>`
    const critical = path.has(t.id)
    const paths = t.owner_paths.map(file => `<code>${escapeText(file)}</code>`).join('')
    const gates = t.gates.map(g => `<span class="gate">${escapeText(g)}</span>`).join('')
    const prereqs = t.depends_on.map(jump).join('')
    return `<li id="${escapeText(t.id)}" tabindex="-1" data-lane="${escapeText(t.lane)}" data-wave="${t.phase}" data-feature="${escapeText(feature(t))}" data-critical="${critical}">
      <div class="key"><a href="#${encodeURIComponent(t.id)}">${escapeText(t.id)}</a><span>Wave ${t.phase}</span><span class="status">Parked</span></div>
      <div class="work"><h3><a href="components/${encodeURIComponent(t.component)}.md#${encodeURIComponent(t.id.toLowerCase())}">${escapeText(t.title)}</a></h3>
        <div class="meta"><a href="components/${encodeURIComponent(t.component)}.md">${escapeText(renamed.get(t.component) ?? t.component)}</a>
          <span>${escapeText(t.lane)}</span><span>${escapeText(feature(t))}</span><span>Complexity ${t.complexity}</span>
          ${critical ? '<strong>Critical path</strong>' : ''}${issue}</div>
        ${paths ? `<details><summary>Owned paths</summary>${paths}</details>` : ''}</div>
      <div><span class="mobile">Prerequisites</span><div class="links">${prereqs || 'None'}</div></div>
      <div><span class="mobile">Gates</span>${gates || 'None'}</div>
    </li>`.replace(/\n\s*/g, ' ')
  }

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>V1 build order · Aiur</title>
<style>${styles.replace(/\n\s*/g, ' ')}</style>
</head><body>
<a class="skip" href="#tickets">Skip to tickets</a>
<header id="top"><div class="brand"><svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
<path d="M5 5v16M5 13h6a6 6 0 0 0 6-6V5" stroke="currentColor" stroke-width="2.5"/>
<g fill="currentColor"><circle cx="5" cy="5" r="4"/><circle cx="5" cy="21" r="4"/><circle cx="17" cy="5" r="4"/></g></svg>
aiur <span>V1 / Planning</span></div><span>Plan ${escapeText(graph.plan_version)}</span></header>
<main>
<div class="headline"><h1>Build order</h1><span class="status">Parked</span></div>
<p>Implementation is on hold. Waves show dependency depth. Follow the <a href="launch/ORDER.md">priority order</a> for one approved component at a time.</p>
<div class="overview">
  <section aria-labelledby="waves"><h2 id="waves">Tickets by wave</h2>
    <p>${tickets.length} tickets · ${lanes.length} lanes · ${waves.size} waves</p>
    <nav aria-label="Jump to a wave" class="chart">${chart}</nav>
  </section>
  <section aria-labelledby="path"><h2 id="path">Critical path</h2>
    <p>One longest chain of prerequisites. The capstone is ${jump(graph.capstone)}.</p>
    <nav class="links chain" aria-label="Critical path">${graph.critical_path.map(jump).join('<span aria-hidden="true">→</span>')}</nav>
  </section>
</div>
<section id="tickets" tabindex="-1" aria-labelledby="list-title">
  <div class="headline"><h2 id="list-title">Tickets</h2><output id="count" aria-live="polite">${tickets.length} of ${tickets.length}</output></div>
  <form id="filters" role="search" aria-label="Ticket filters" hidden>
    <label>Search<input id="search" type="search" placeholder="ID, title, path or gate" autocomplete="off"></label>
    <label>Lane<select id="lane"><option value="">All lanes</option>${options(lanes)}</select></label>
    <label>Feature<select id="feature"><option value="">All features</option>${options(unique(tickets.map(feature)))}</select></label>
    <label>Wave<select id="wave"><option value="">All waves</option>${[...waves.keys()].map(n => `<option value="${n}">Wave ${n}</option>`).join('')}</select></label>
    <label class="check"><input id="only-path" type="checkbox">Critical path</label><button id="clear" type="button">Clear</button>
  </form>
  <div class="head columns" aria-hidden="true"><span>Ticket</span><span>Work and ownership</span><span>Prerequisites</span><span>Gates</span></div>
  <p id="empty" hidden>No matching tickets. Try a shorter search or clear the filters.</p>
  <ol role="list">
${tickets.map(row).join('\n')}
  </ol>
</section>
</main>
<a class="back" href="#tickets">↑ Tickets</a>
<script>${interactions}</script>
</body></html>\n`
}

// Standalone equivalents of the aiur-style light and dark dashboard palette.
const styles = `
:root { color-scheme:light dark; --paper:#e7d6b2; --surface:#f4ecd9; --ink:#2a2520; --muted:#5f5645;
  --line:#2a251a40; --blue:#1a4aa8; --tint:#1f57c418; --amber:#75530d; --mono:ui-monospace,Consolas,monospace }
@media(prefers-color-scheme:dark) {
  :root { --paper:#16171a; --surface:#1e2025; --ink:#edeef0; --muted:#acb0ba; --line:#dde2eb36;
    --blue:#8fbcff; --tint:#2f86ff26; --amber:#f1cf6f }
}
* { box-sizing:border-box }
[hidden] { display:none !important }
body { margin:auto; max-width:1380px; padding:0 clamp(14px,4vw,54px) 6rem; background:var(--paper); color:var(--ink);
  font:15px/1.5 system-ui,sans-serif; overflow-wrap:anywhere; font-variant-numeric:tabular-nums }
header,.brand,.headline,.links,.meta,.check { display:flex; flex-wrap:wrap; align-items:center; gap:.6rem }
header { justify-content:space-between; border-bottom:1px solid var(--line); padding:16px 0; color:var(--muted); font-size:.85rem }
.brand { color:var(--ink); font-size:1.45rem; font-weight:700; letter-spacing:-.045em }
.brand span { color:var(--muted); font:600 .78rem var(--mono); letter-spacing:.04em; text-transform:uppercase; margin-left:.6rem }
svg,strong { color:var(--blue) }
a { color:var(--blue); text-decoration-thickness:1px; text-underline-offset:.18em }
a:hover { text-decoration-thickness:2px }
:focus-visible { outline:3px solid var(--blue); outline-offset:3px }
h1,h2,h3 { margin:0; line-height:1.25; letter-spacing:-.025em }
h1 { font-size:clamp(2.15rem,4vw,3.1rem); letter-spacing:-.05em }
h2 { font-size:1.21rem }
h3 { font-size:1.03rem }
h3 a { color:inherit; text-decoration:none }
h3 a:hover { text-decoration:underline; color:var(--blue) }
p { margin:.4rem 0 0; color:var(--muted); max-width:76ch }
.headline { margin-top:2rem; gap:1rem }
.status { color:var(--amber); background:color-mix(in srgb,var(--amber) 10%,transparent); padding:.18rem .52rem;
  font-size:.79rem; font-weight:650; border-radius:6px }
.status:before { content:""; display:inline-block; height:.7em; width:2px; margin-right:.45em; border-inline:2px solid }
.overview { display:grid; grid-template-columns:1.1fr 1fr; gap:16px; margin:1.4rem 0 }
.overview section { padding:1.25rem; background:var(--surface); border:1px solid var(--line); border-radius:15px; min-width:0 }
.chart { display:grid; grid-template-columns:repeat(auto-fit,minmax(28px,1fr)); gap:4px; margin-top:.8rem }
.chart a { display:flex; flex-direction:column; align-items:center; justify-content:flex-end; gap:5px; border-radius:6px;
  padding:5px 0; color:var(--muted); text-decoration:none; font:600 .82rem var(--mono) }
.chart b { color:var(--ink) }
.chart span { display:block; width:min(82%,58px); border-radius:4px 4px 1px 1px; background:var(--blue) }
.chart a:hover,.chart a:focus-visible { background:var(--tint); color:var(--blue) }
.links { gap:5px }
.chain { margin:1rem 0 0; color:var(--muted); gap:.55rem }
.jump { display:inline-block; color:var(--blue); background:var(--tint); font:600 .8rem/1.4 var(--mono);
  padding:.3rem .42rem; border-radius:5px; text-decoration:none }
.jump:hover { text-decoration:underline }
output { color:var(--muted); font-size:.9rem }
form { display:grid; align-items:end; grid-template-columns:1.5fr 1fr 1.2fr .8fr auto auto; gap:12px; margin:1.2rem 0 }
label { min-width:0; font-weight:600; font-size:.84rem }
input,select,button { font:inherit; color:inherit; min-width:0; accent-color:var(--blue) }
input[type=search],select,button { width:100%; display:block; height:42px; margin-top:5px; font-size:1rem; font-weight:450;
  border:1px solid var(--muted); padding:0 .6rem; border-radius:8px; background:var(--surface); text-overflow:ellipsis }
.check { min-height:42px }
input[type=checkbox] { height:1.15rem; width:1.15rem; margin:0 }
button,select,.check,summary { cursor:pointer }
button { background:var(--blue); color:var(--surface); padding:0 1rem; font-weight:600; border-color:transparent }
button:hover { text-decoration:underline }
ol { margin:0; padding:0; list-style:none; border-radius:12px; background:var(--surface) }
li,.columns { display:grid; grid-template-columns:7.5rem minmax(0,2fr) minmax(0,1fr) minmax(0,1fr); gap:1.3rem; padding:1.1rem }
li { border-bottom:1px solid var(--line); color:var(--muted); font-size:.9rem; scroll-margin-top:12px }
li:last-child { border:none }
li:target { box-shadow:inset 4px 0 var(--blue); background:var(--tint); color:var(--ink) }
li:target .jump { background:var(--surface) }
.head,.mobile { color:var(--muted); font-size:.76rem; font-weight:700; text-transform:uppercase; letter-spacing:.06em }
.head { padding-block:.65rem }
@media(min-width:761px) {
  .mobile { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%) }
}
.key { display:flex; flex-direction:column; gap:6px; align-items:start }
.key a,.meta a { font:600 .87rem var(--mono) }
.work { color:var(--ink); min-width:0 }
.meta { color:var(--muted); margin:.5rem 0; font-size:.83rem; row-gap:.2rem }
summary { width:fit-content; font-size:.8rem; color:var(--muted) }
code { display:block; font:.8rem/1.5 var(--mono); margin-top:.4rem }
.gate { display:block; color:var(--amber) }
.gate + .gate { margin-top:.35rem }
.back,.skip { position:fixed; bottom:1rem; right:1rem; background:var(--ink); color:var(--surface);
  padding:.6rem .95rem; border-radius:1.5rem; font-weight:600; font-size:.85rem; text-decoration:none }
.skip { bottom:auto; top:1rem; left:1rem; right:auto }
.back { opacity:.95 }
li,li a,summary { scroll-margin-bottom:4rem }
.skip:not(:focus) { transform:translateY(-200%) }
@media(max-width:1040px) {
  form { grid-template-columns:repeat(3,minmax(0,1fr)) }
  .overview { grid-template-columns:1fr }
  li,.columns { grid-template-columns:6rem minmax(0,2fr) minmax(0,1fr) minmax(0,1fr); gap:.85rem }
}
@media(max-width:760px) {
  form { grid-template-columns:repeat(2,minmax(0,1fr)) }
  form label:first-child,form button { grid-column:1/-1 }
  .head { display:none }
  .mobile { display:block; margin-bottom:.3rem }
  li { display:block }
  li > div + div { margin-top:1rem }
  .key { flex-direction:row; flex-wrap:wrap; align-items:center; gap:.65rem }
  .key .status { margin-left:auto }
  .overview section { padding:1rem }
}
@media print { form,.back,.skip { display:none } li { break-inside:avoid } }
`

const interactions = `
const get = id => document.getElementById(id)
const filters = get('filters')
const rows = Array.from(document.querySelectorAll('ol > li'), row => ({
  row, text: row.textContent.toLowerCase()
}))
function filter() {
  const terms = get('search').value.trim().toLowerCase().split(/\\s+/)
  const exact = terms.length === 1 && get(terms[0].toUpperCase())?.matches('ol > li')
  const fields = ['lane','wave','feature'].map(name => [name,get(name).value])
  const critical = get('only-path').checked
  let count = 0
  for (const {row,text} of rows) {
    row.hidden = (critical && row.dataset.critical !== 'true') ||
      fields.some(([name,value]) => value && value !== row.dataset[name]) ||
      (exact ? row.id.toLowerCase() !== terms[0] : terms.some(term => !text.includes(term)))
    if (!row.hidden) count++
  }
  get('count').textContent = count + ' of ' + rows.length
  get('empty').hidden = count !== 0
}
function reset() {
  filters.reset()
  filter()
}
filters.hidden = false
filters.addEventListener('input', filter)
filters.addEventListener('submit', event => event.preventDefault())
get('clear').addEventListener('click', () => { reset(); get('search').focus() })
// A prerequisite may be in another wave or outside the filtered lane.
function reveal(hash) {
  const target = get(hash.slice(1))
  if (target && target.hidden && target.matches('ol > li')) {
    reset()
    target.focus({preventScroll:true})
    target.scrollIntoView()
  }
}
document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]')
  if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) reveal(link.hash)
})
window.addEventListener('hashchange', () => reveal(location.hash))
filter()
reveal(location.hash)
`
