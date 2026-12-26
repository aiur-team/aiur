import { $, $$ } from './ui.js'
import { chain } from './model.js'
import { drawCards } from './graph.js'

const root = document.documentElement
function setTheme(light:boolean) {
  root.dataset.theme = light ? 'light' : 'dark'
  $('#tt-sun').style.display = light ? 'none' : ''
  $('#tt-moon').style.display = light ? '' : 'none'
  $('#tt').ariaLabel = light ? 'Switch to dark theme' : 'Switch to light theme'
}
setTheme(root.dataset.theme === 'light')
$('#tt').onclick = () => {
  setTheme(root.dataset.theme !== 'light')
  try { localStorage.setItem('aiur-theme',root.dataset.theme!) } catch { /* optional */ }
}

for (const button of $$('.apx-toggle button')) {
  button.onclick = () => {
    button.closest<HTMLElement>('.eps')!.dataset.proto = button.dataset.proto
    for (const peer of $$('.apx-toggle button')) {
      peer.classList.toggle('on',peer===button)
      peer.setAttribute('aria-pressed',String(peer===button))
    }
  }
}

// Keep the small Runner example on the same path and wire logic as the full graph.
const grid = $('.bo-grid')
const group = $('.bo')
const links = new Map<number,{need:number[],next:number[]}>()
const nodes = $$('.bo-node')
let pinned=0
for (const node of nodes) {
  const id=Number(node.dataset.id)
  const need=(node.dataset.dep||'').split(',').filter(Boolean).map(Number)
  links.set(id,{need,next:[]})
  for(const parent of need) links.get(parent)!.next.push(id)
  node.onpointerenter = node.onfocus = () => paint(pinned || id)
  node.onpointerleave = node.onblur = () => paint(pinned)
  node.querySelector<HTMLButtonElement>('.bo-dep')!.onclick=()=>{
    pinned=pinned===id ? 0 : id
    paint(pinned)
  }
}
function paint(id:number) {
  const depth=id ? chain(links,id) : new Map<number,number>()
  group.classList.toggle('is-pin',!!pinned)
  group.classList.toggle('is-hl',!!id)
  for (const node of nodes) {
    const n=Number(node.dataset.id)
    node.classList.toggle('pinned',pinned===n)
    node.querySelector('button')!.setAttribute('aria-pressed',String(n===pinned))
    node.classList.toggle('hl-src',id===n)
    node.classList.toggle('hl',id!==n&&depth.has(n))
    node.style.setProperty('--d',String(depth.get(n)??0))
  }
  for (const path of grid.querySelectorAll<SVGPathElement>('path[data-from]')) {
    const a=depth.get(Number(path.dataset.from)), b=depth.get(Number(path.dataset.to))
    path.classList.toggle('hl',a!==undefined&&b!==undefined)
    path.style.setProperty('--d',String(Math.min(a??0,b??0)))
  }
}
const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
svg.classList.add('bo-wires')
svg.setAttribute('aria-hidden','true')
grid.prepend(svg)
function redraw() { drawCards([grid],true); paint(pinned) }
new ResizeObserver(redraw).observe(grid)
grid.closest('details')!.addEventListener('toggle', redraw)
redraw()
