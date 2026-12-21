// Optional author preview. Run node skill-view.mts > index.html beside a copy of SKILL-MAP.svg named map.svg.
import assert from 'node:assert/strict'
import { anchor } from './skill-tree.mts'
import { skillIndex, type Skill } from './skill-index.mts'
import { areas } from './skill-map.mts'

const { rows, byId, rules } = skillIndex()
const base = 'https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/'
const directory = base + 'implementation/integration/'
const sourceNames: Record<string, string> = {
  V0: 'Aiur V0', E: 'its-everdred', M: 'Matt Pocock', OGM: 'Open Game Maker', A: 'Anthropic'
}
const esc = (value: string) => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const id = (s: Skill) => esc(anchor(s.name))
function github(path: string, label: string, note?: string) {
  const url = new URL(path, directory)
  assert(url.origin === 'https://github.com' && !url.username && !url.password)
  return `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(label)}${note ? '<small>' + esc(note) + '</small>' : ''}</a>`
}

function action(s: Skill) {
  const held = s.id === 'BO-70' || s.id === 'BO-71'
  const branch = s.name.startsWith(s.family + ' ')
  const name = branch ? `<span>${esc(s.family)} </span>${esc(s.name.slice(s.family.length + 1))}` : esc(s.name)
  const owner = /^BO-\d+$/.test(s.owner) ? github('../components/' + s.owner + '.md', s.owner + ' spec') : ''
  const guide = s.status === 'Outline' ? '' : github(s.guide, s.status === 'File' ? 'Draft file' : s.status)
  const rule = s.rule ? `<p class="rule">${github(base + 'studies/skills.md#rule-' + s.rule, 'Rule / ' + s.rule)} ${esc(rules[s.rule].text)}</p>` : ''
  const next = (s.when ?? []).map(([cue, target]) => {
    const peer = byId.get(target)!
    return `<a href="#${id(peer)}">${esc(cue)}<code>→ ${esc(peer.number)}  ${esc(peer.name)}</code></a>`
  })
  const refs = s.citations.map(c => github(c.url, (sourceNames[c.kind] ?? c.kind) + ' / ' + c.name, c.use))
  return `<details${s.name !== s.family ? ' class="child"' : ''}>
<summary><span>${esc(s.number)}</span><code>${name}</code><small>${held ? '<b>On hold</b>' : esc(s.status)}</small></summary>
<div id="${id(s)}" class="body">
<p>${esc(s.task!)}</p>
${held ? '<p><b>On hold until the owner requests work.</b></p>' : ''}
<p class="gap"><strong>${held ? esc(s.status) : 'Next'}</strong> ${esc(s.gap)}</p>
<div class="links">${owner}${guide}</div>${rule}
${next.length ? '<h4>Only if needed</h4><div class="next">' + next.join('') + '</div>' : ''}
${refs.length ? '<h4>Sources</h4><div class="sources">' + refs.join('') + '</div>' : ''}
</div></details>`
}

const sections = [...Map.groupBy(rows, s => s.area)].map(([area, members]) => {
  const name = areas[area as keyof typeof areas]
  assert(name)
  const families = [...Map.groupBy(members, s => s.family)].map(([family, list]) => {
    const label = list[0].name === family ? '' : '<h3>' + esc(family) + '</h3>'
    return `<article aria-label="${esc(family)}">${label}${list.map(action).join('\n')}</article>`
  })
  const key = esc(area)
  return {
    jump: `<a class="${key}" href="#area-${key}">${esc(name)}</a>`,
    body: `<section class="${key}" id="area-${key}"><h2>${esc(name)} <span>${members.length}</span></h2>${families.join('\n')}</section>`
  }
})
const counts = [...Map.groupBy(rows, s => s.status)].map(([status, group]) =>
  `<span><strong>${group.length}</strong> ${status === 'File' ? 'draft files' : esc(status.toLowerCase())+'s'}</span>`)

console.log(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Skill hierarchy | Aiur V1 design library</title>
<style>
:root{color-scheme:dark;--muted:#afc1d9;--line:#2b3c53;--ink:#eaf2fa;--tint:#8ad4ff}
.plan{--tint:#ff9691}.run{--tint:#ffb37a}.ship{--tint:#f6da80}.usage{--tint:#80dfbe}.connect{--tint:#8cc6ff}.extend{--tint:#bdadff}
*{box-sizing:border-box}
body{margin:auto;max-width:52rem;background:#0d1420;color:var(--ink);font:1rem/1.5 Inter,system-ui,sans-serif;padding:0 clamp(12px,4vw,32px) 4rem;overflow-wrap:anywhere}
a{color:var(--tint);text-underline-offset:.18em}
a:focus-visible,summary:focus-visible{outline:2px solid #fff;outline-offset:-2px;border-radius:6px}
code,h3,summary>span{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
h1,h2,h3,h4,p{margin:0}
header{padding:22px 0 10px;color:var(--muted)}
.top,h2,.counts,.links{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.top{justify-content:space-between}
.top strong,h4{text-transform:uppercase;letter-spacing:.11em;font-size:.74rem}
.top strong{color:var(--tint)}.top a{font-size:.88rem;padding:10px 0}
h1{font-size:clamp(2rem,6vw,3rem);letter-spacing:-.04em;color:var(--ink);line-height:1.15;margin:6px 0 12px}
.counts{column-gap:16px;margin-top:12px;font-size:.84rem}.counts strong{color:var(--ink)}
nav{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;background:#0d1420;padding:8px 0}
nav a,.links a{min-height:44px;display:flex;align-items:center;justify-content:center;background:#1b2a40;padding:10px 8px;text-align:center;border-radius:8px;text-decoration:none;font-weight:600;font-size:.85rem}
nav a:hover,.links a:hover,summary:hover,.next a:hover,.sources a:hover{background:#22344d}
h2{font-size:1.3rem;letter-spacing:-.02em;color:var(--tint);padding:20px 0 10px}
h2 span{color:var(--muted);font-size:.85rem;font-weight:500}
article{border:1px solid var(--line);background:#131e2e;border-radius:13px;margin-bottom:9px}
article:has(details[open]){border-color:var(--tint)}
h3{padding:12px 14px;color:var(--tint);font-size:.95rem}
details+details,h3+details{border-top:1px solid var(--line)}
details,article{scroll-margin-top:8px}
summary{display:grid;grid-template-columns:3ch 1fr auto .7rem;gap:9px;align-items:center;min-height:49px;list-style:none;padding:10px 14px;cursor:pointer;border-radius:12px}
summary::-webkit-details-marker{display:none}
summary::after{content:"";width:7px;height:7px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin-top:-4px}
[open]>summary::after{transform:rotate(225deg);margin-top:4px}
summary>span,summary small{font-size:.78rem;color:var(--muted)}
summary code{color:var(--tint);font-weight:600;font-size:.92rem}
.child:not([open]) code{color:var(--ink);font-weight:450;padding-left:12px;border-left:1px solid #516988}
.child:not([open]) code span{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.body{padding:0 14px 15px;scroll-margin-top:calc(var(--offset,1rem) + 4rem);font-size:.94rem}
h3+details .body{scroll-margin-top:calc(var(--offset,1rem) + 7rem)}
.gap,.rule,.sources small,h4{color:var(--muted)}
.gap,.rule{margin-top:9px}.gap strong{color:var(--ink);margin-right:4px}b{color:#ffbf8c}
.links{margin:12px 0}.links a{padding-inline:14px}.rule a{margin-right:5px}
h4{margin:18px 0 6px}
.next,.sources{display:grid;gap:5px}
.next a,.sources a{background:#19293e;padding:11px 12px;border-radius:8px;font-size:.9rem;text-decoration:none}
.next a{color:var(--ink)}.next code,.sources small{display:block;margin-top:4px}
.next code{color:var(--tint);font-size:.86rem}.sources small{font-size:.85rem}
.body a[target]::after,.sources a::before{content:" ↗︎"}.sources a::before{float:right;margin-left:6px}.body .sources a[target]::after{content:none}
footer{display:flex;justify-content:space-between;gap:12px;margin-top:24px}
@media(max-width:40rem){nav{grid-template-columns:repeat(3,1fr)}nav a{padding-inline:3px;font-size:.8rem}summary{padding-inline:10px;gap:6px}summary code{font-size:.87rem}}
@media(min-height:34rem){nav{position:sticky;top:0;z-index:1}:root{--offset:4rem}section,details,article{scroll-margin-top:var(--offset)}}
@media(min-height:34rem) and (max-width:40rem){:root{--offset:7rem}section,details,article{scroll-margin-top:var(--offset)}}
</style></head><body id="top">
<header><div class="top"><strong>Aiur / V1 research</strong><a href="./map.svg">Full diagram ↗</a></div>
<h1>Skill hierarchy</h1>
<p>These are proposed V1 skills. Start with <a href="#aiur">/aiur</a> or open one action. Follow a link only for a missing answer.</p>
<div class="counts">${counts.join('')}</div></header>
<nav aria-label="Skill areas">${sections.slice(1).map(s => s.jump).join('')}</nav>
<main>${sections.map(s => s.body).join('\n')}</main>
<footer><a href="#top">Back to top ↑</a>${github('SKILL-STATUS.md','Source audit')}</footer>
<script>
// Fragments point inside native disclosures. Keep the command in view when jumping between them.
function reveal(){
  const entry=document.getElementById(location.hash.slice(1))?.closest('details')
  if(!entry)return
  entry.open=true
  entry.querySelector('summary').focus({preventScroll:true})
  const target=entry.previousElementSibling?.matches('h3') ? entry.parentElement : entry
  target.scrollIntoView()
}
addEventListener('hashchange',reveal)
reveal()
</script></body></html>`)
