import { $, $$, esc, status, label, icon, countDone, chip, percent } from './ui.js'
import { chain, type Ticket, type Board } from './model.js'

const number = (n:number) => String(n).padStart(2,'0')
const key = (t:Ticket) => `data-id="${t.n}" data-dep="${t.need.join(',')}" data-pick="${t.n}" aria-label="${label(t)}"`

function card(t:Ticket) {
  const badges = `<span class="card-id">#${t.n}</span><span class="owner">${esc(t.name)}</span>`
  const outgoing = t.next.length ? `<span class="bo-dep" title="Direct dependents" aria-label="${t.next.length} direct dependents">${icon('dag',15)}${t.next.length}</span>` : ''
  return `<button class="bo-node tile ${t.state}" ${key(t)}>
    <span class="tile-head">${badges}${outgoing}</span>
    <strong>${esc(t.title)}</strong>
    <span class="tile-foot">${status(t)}<span class="meta">${t.prs.length ? 'PR #'+t.prs[0].number :
      t.state !== 'done' && t.need.length ? t.done+'/'+t.need.length+' inputs' : t.points+' pt'}</span></span>${percent(t)}</button>`
}

// Follow the published rank within each stage. Branches inside an owner have
// room to split, then converge. The map draws the cross-stage edges too.
function groupsOf(items:Ticket[]) {
  const chunks:Ticket[][] = []
  for (const t of items) {
    if (chunks.at(-1)?.[0].owner !== t.owner) chunks.push([])
    chunks.at(-1)!.push(t)
  }
  const blocks: {loose:boolean,items:Ticket[]}[] = []
  for (const chunk of chunks) {
    const ids = new Set(chunk.map(t=>t.n))
    const wired = chunk.length > 1 && chunk.some(t=>t.need.some(n=>ids.has(n)))
    if (!wired && blocks.at(-1)?.loose) blocks.at(-1)!.items.push(...chunk)
    else blocks.push({loose:!wired, items:chunk})
  }
  return blocks
}
export function milestones(groups:Board['groups'], visible:Ticket[]) {
  const set = new Set(visible.map(t => t.n))
  return groups.map(g => {
    const items = g.tickets.filter(t => set.has(t.n))
    if (!items.length) return ''
    const part = items.length !== g.tickets.length
    const done = countDone(g.tickets), all = g.tickets.length
    const blocks = groupsOf(items).map(b => {
      const columns = new Map<number,number>()
      for (const t of b.items) {
        const k = Math.max(0,...t.need.map(x=>columns.get(x)||0))+1
        columns.set(t.n, k)
      }
      const span = Math.max(...columns.values())
      const chunks = Array.from({length:span},(_,i)=>b.items.filter(t=>columns.get(t.n)===i+1))
      return b.loose ? `<div class="tiles loose">${b.items.map(card).join('')}</div>` :
        `<div class="bo-grid tiles linked" style="--cols:${span}">
          <svg aria-hidden="true" class="wires"></svg>${chunks.map(c=>`<div class="lane">${c.map(card).join('')}</div>`).join('')}</div>`
    }).join('')
    return `<section class="ms ${g.tickets.every(t=>t.state==='deferred')?'locked':''}" id="group-${g.group}">
      <div class="ms-h"><span class="ms-v">${number(g.group+1)}</span>
      <h2>${esc(g.name)}</h2><span class="ms-amount ${done===all?'done':''}">${done===all?icon('done',15):''}${done}/${all} complete</span>
      ${part?`<span class="meta">${items.length} shown</span>`:''}</div>
      <div class="bo">${blocks}</div></section>`
  }).join('')
}

export function table(visible:Ticket[], by:Board['by'], recheck=false) {
  const caption=recheck?'Recheck after':'Depends on'
  function inputs(t:Ticket) {
    const ids=recheck?t.unfinished:t.need
    const links=ids.slice(0,3).map(n=>chip(by.get(n)!)).join('') || '<span class="meta">None</span>'
    const rest=ids.length>3?`<button class="rel" data-pick="${t.n}">+${ids.length-3}</button>`:''
    return `<span class="pre" data-caption="${recheck?caption:'Needs'}">${links}${rest}</span>`
  }
  return `<div class="tks"><div class="tks-h"><span>Order</span><span>Ticket</span><span>Progress</span><span>${caption}</span></div>`+
    visible.map(t=>`<div class="list-row ${t.state}"><button class="ticket-line" ${key(t)}>
      <span class="meta rank">${t.rank}</span><span><span class="subtitle">#${t.n} / ${esc(t.name)}</span><strong>${esc(t.title)}</strong></span>
      ${status(t)}</button>${inputs(t)}</div>`).join('')+'</div>'
}

const curve = (x:number,y:number,a:number,b:number,down:boolean) => down ?
  `M${x},${y}C${x},${(y+b)/2} ${a},${(y+b)/2} ${a},${b}` :
  `M${x},${y}C${(x+a)/2},${y} ${(x+a)/2},${b} ${a},${b}`
function wire(a:number|string,b:number|string,d:string,tone='') {
  return `<path data-from="${a}" data-to="${b}" class="${tone}" d="${d}"/>`
}
export function drawCards(rows = $$('.tiles.linked'), vertical=false) {
  const draws = rows.map(row=>{
    const svg=row.querySelector('svg')!, r=row.getBoundingClientRect(), boxes=new Map<string,DOMRect>()
    const down=vertical || getComputedStyle(row).display==='flex'
    const nodes=[...row.querySelectorAll<HTMLElement>('[data-id]')]
    for(const node of nodes) boxes.set(node.dataset.id!,node.getBoundingClientRect())
    const markup=nodes.flatMap(node=>(node.dataset.dep??'').split(',').map(dep=>{
      const a=boxes.get(dep),b=boxes.get(node.dataset.id!)
      if(!a || !b) return ''
      const start:[number,number] = down ? [(a.left+a.right)/2-r.left,a.bottom-r.top] : [a.right-r.left,(a.top+a.bottom)/2-r.top]
      const end:[number,number] = down ? [(b.left+b.right)/2-r.left,b.top-r.top] : [b.left-r.left,(b.top+b.bottom)/2-r.top]
      return wire(dep,node.dataset.id!,curve(...start,...end,down))
    })).join('')
    return ()=>{svg.innerHTML=markup}
  })
  draws.forEach(draw=>draw())
}

export function pathLight(by:Board['by'], n:number) {
  const depth = n ? chain(by,n) : new Map()
  const canvas = $('#view')
  canvas.classList.toggle('lit',!!n)
  for (const el of canvas.querySelectorAll<HTMLElement>('[data-id]')) {
    const id=Number(el.dataset.id), d=depth.get(id)
    el.classList.toggle('hl-src',id===n)
    el.classList.toggle('hl',d!=null)
    if(d!=null) el.style.setProperty('--intensity',String(Math.max(.65,1-d*.08)))
  }
  for (const el of canvas.querySelectorAll<SVGPathElement>('[data-from]')) {
    const a=Number(el.dataset.from),b=Number(el.dataset.to)
    el.classList.toggle('hl',depth.has(a)&&depth.has(b))
    el.classList.toggle('direct',a===n||b===n)
  }
}


// A column per implementation owner. A/B/C in one owner can share a wave.
// Split siblings within their cell instead of changing any ticket's rank.
export function layout(tasks:Ticket[], width:number, height:number, step:number) {
  const columns = [...new Set(tasks.map(t=>t.owner))]
  const waves = [...new Set(tasks.map(t=>t.wave))].sort((a,b)=>a-b)
  const lanes = new Map<string,number>(), offsets = new Map<string,number>()
  const items = new Map<number,{x:number,y:number,w:number,h:number,t:Ticket}>(), rows = new Map<string,Ticket[]>(), edges:string[]=[]
  for (const t of tasks) {
    const k=t.wave+'/'+t.owner
    const siblings=rows.get(k)||[]
    siblings.push(t)
    rows.set(k,siblings)
    lanes.set(t.owner,Math.max(lanes.get(t.owner)||1,siblings.length))
  }
  let tracks=0
  for(const column of columns){
    offsets.set(column,tracks)
    tracks+=lanes.get(column)!
  }
  const pitch = Math.max(width/tracks,step)
  const band = Math.max(width<440?26:36,Math.floor(height/waves.length),pitch>52?74:0)
  for (const siblings of rows.values()) for(const [i,t] of siblings.entries()) {
    const cell=pitch*lanes.get(t.owner)!/siblings.length
    const x=pitch*offsets.get(t.owner)!+cell*(i+.5)
    const shift=pitch<4 && siblings.length>1 ? (i%2 ? 1:-1)*band*.2 : 0
    const y=(waves.indexOf(t.wave)+.5)*band+shift
    const ids=pitch>=60
    const w=ids ? Math.min(cell-6,220) : Math.min(24,cell*(shift?1.5:.78))
    const h=ids ? 42 : Math.min(24,Math.max(shift?6:8,w))

    items.set(t.n,{x,y,w,h,t})
  }
  for (const {x,y,h,t} of items.values()) for(const n of t.need) {
    const p=items.get(n)
    const tone=t.state==='done'?'landed':t.state==='blocked'?'blocking':['draft','review'].includes(t.state)?'in-review':''
    if(p)edges.push(wire(n,t.n,curve(p.x,p.y+p.h/2,x,y-h/2,true),tone))
  }
  return { w:pitch*tracks,h:band*waves.length,band,waves,items:[...items.values()],edges,pitch }
}

export function map(visible:Ticket[],width:number,height:number,step:number,locked:number) {
  const gutter = width<520?35:58
  const L=layout(visible, Math.max(150,width-gutter-32), Math.max(0,height-(width<520?115:95)), step)
  const painted=L.items.map(({x,y,w,h,t})=>{
    const content=w>=54?`<span>#${t.n}</span>${w>80?`<small>${esc(t.name)}</small>`:''}`:w>=17?icon(t.state,14):''
    return `<button class="bo-node mark ${t.state} ${w<54?'tiny':''}" ${key(t)}
      style="left:${x}px;top:${y}px;width:${w}px;height:${h}px" data-tip="${t.n}">${content}</button>`
  }).join('')
  const axis=L.waves.map(w=>`<div><b>W${w}</b><span>${visible.filter(t=>t.wave===w).length}</span></div>`).join('')
  const bands=L.waves.map((_,i)=>`<div class="wave" style="top:${i*L.band}px"></div>`).join('')
  return `<div class="map-frame" style="--gutter:${gutter}px;--band:${L.band}px">
    <div class="map-tools"><span><strong>${visible.length} tickets</strong><span> / ${L.edges.length} dependencies</span></span>
    <div class="zoom"><button class="chip" data-zoom="0" aria-pressed="${!step}">Fit</button><button class="chip" data-zoom="90" aria-pressed="${step>=90}">IDs</button>
    <button class="tool" data-zoom="-" aria-label="Zoom out" ${!step?'disabled':''}>${icon('minus')}</button>
    <button class="tool" data-zoom="+" aria-label="Zoom in" ${step>=280?'disabled':''}>${icon('plus')}</button></div></div>
    <div class="bo-scroll" tabindex="0" aria-label="Scrollable dependency map. Each row is the earliest possible wave.">
      <div class="axis" style="height:${L.h}px">${axis}</div>
      <div class="bo-grid map" style="width:${L.w}px;height:${L.h}px">
        ${bands}<svg aria-hidden="true" class="wires">${L.edges.join('')}</svg>${painted}
      </div>
    </div>
    <div class="map-foot" id="focus-note">${locked?`Tracking #${locked}. <button data-reset>Clear</button>`:'Rows show dependency waves. Choose IDs to zoom in, then select a ticket.'}</div></div>`
}
