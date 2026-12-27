import type { PullFlow } from '../group-delivery/src/pulls.ts'
import type { Contribution, SlotContext } from './shell.ts'

const hour = 3_600_000
const valid = (n: number) => Number.isSafeInteger(n) && n >= 0
const label = (s: string) => typeof s === 'string' && s.isWellFormed() && !!s.trim()
const total = (counts: readonly (number|null)[]) => counts.reduce<number>((sum, n) => sum + (n ?? 0), 0)

function snapshot(value: unknown, project: string): PullFlow | undefined {
  let data: PullFlow
  try { data = structuredClone(value) as PullFlow } catch { return }
  if (!data || !label(project) || data.project !== project || !valid(data.fromMs) || !valid(data.untilMs) ||
      data.untilMs > 8.64e15 || !Array.isArray(data.hours) || !Array.isArray(data.repositories)) return
  const { hours, repositories } = data
  if (!hours.length || !repositories.length || hours.length * repositories.length > 65_536 ||
      data.untilMs - data.fromMs !== hours.length * hour) return
  const sums: (number|null)[] = Array(repositories.length).fill(0)
  for (const [i, row] of hours.entries()) {
    if (!row || row.fromMs !== data.fromMs + i * hour || !Array.isArray(row.merged) ||
        row.merged.length !== sums.length || (row.open !== null && !valid(row.open)) ||
        (row.open === null) !== row.merged.includes(null)) return
    for (const [j, n] of row.merged.entries()) {
      if (n !== null && !valid(n)) return
      const prev = sums[j]
      sums[j] = prev === null || n === null ? null : prev + n
    }
    if (!valid(total(row.merged))) return
  }
  for (const [i, repo] of repositories.entries()) {
    if (!repo || !label(repo.id) || !label(repo.name) || repo.merged !== sums[i] ||
        (i && repositories[i-1].id >= repo.id)) return
  }
  if (valid(total(sums))) return data
}

const css = `
.aiur-pulls{position:relative;container-type:inline-size;margin:0;min-width:0;font-variant-numeric:tabular-nums;--dim:var(--aiur-color-muted-app,#a8a9b2);--ink:var(--aiur-color-fg,#f2f3f5);color:var(--ink)}
.aiur-pulls figcaption{display:flex;flex-wrap:wrap;align-items:center;gap:.38em .95em;font-size:clamp(.875rem,3.2cqi,1.38rem);line-height:1.35}
.aiur-pulls figcaption span{display:inline-flex;align-items:center;gap:.35em;min-width:0;color:var(--dim);overflow-wrap:anywhere}
.aiur-pulls i{flex:none;width:.88em;height:.88em;border-radius:.17em;order:-1}
.aiur-pulls [role=slider]{position:relative;margin-top:.6rem;cursor:crosshair;outline-offset:-2px;border-radius:.35rem}
.aiur-pulls [role=slider]:focus-visible{outline:2px solid var(--aiur-color-accent,#3184ff)}
.aiur-pulls svg{display:block;width:100%;overflow:visible}
.aiur-pulls output{position:absolute;top:6%;line-height:1.4;box-sizing:border-box;max-width:min(18rem,96%);padding:.45rem .65rem;pointer-events:none;box-shadow:0 3px 14px #0003;border-radius:.5rem;background:var(--aiur-color-surface,#282b31);border:1px solid var(--aiur-color-line,#464951);font-size:.85rem;overflow-wrap:anywhere;white-space:pre-line}
@container(max-width:27rem){.aiur-pulls strong{flex-basis:100%;font-size:1rem}}
`

const color = (i: number) => ['#3184ff','#fb8d3d','#20b797','#ae7cff','#dc5684'][i] ?? 'hsl('+Math.round(i*137.51%360)+' 70% 54%)'
const day = new Intl.DateTimeFormat('en-GB',{ timeZone:'UTC', weekday:'short', day:'numeric' })
const timestamp = (ms: number) => new Date(ms).toISOString().replace('T',' ').replace(/:00\.000Z$|\.000Z$|Z$/,'')

function draw(svg: SVGSVGElement, data: PullFlow, width: number) {
  const { hours } = data
  const height = Math.max(122, Math.min(255, width * .27))
  const font = Math.min(17, Math.max(11, width * .028))
  const merges = hours.map(h => total(h.merged))
  const left = merges.reduce((a,b) => Math.max(a,b),0)
  const right = hours.reduce((a,h) => Math.max(a,h.open ?? 0),0)
  const compact = new Intl.NumberFormat('en',{notation:'compact',maximumSignificantDigits:3})
  const axisLabel = (n:number) => n < 10000 ? String(n) : compact.format(n)
  const margin = (n:number) => (1 + Math.max(axisLabel(n).length,axisLabel(Math.round(n/2)).length) * .61) * font
  const start = margin(left), end = Math.max(start+1,width - margin(right))
  const step = (end - start) / hours.length
  const x = (i:number) => start + (i+.5) * step
  const y = (n:number,max:number) => font + height * (1 - n / (max || 1))
  svg.replaceChildren()
  svg.setAttribute('height',String(height + 3 * font))
  function shape(tag:string, attrs:Record<string,string|number>) {
    const el = svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg',tag)
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,String(v))
    svg.append(el)
    return el
  }
  function axis(px:number, py:number, name:string, align='middle') {
    shape('text',{x:px,y:py,fill:'var(--dim)','font-size':font,'text-anchor':align,'dominant-baseline':'central'}).textContent = name
  }
  for (const f of [0,.5,1]) shape('line',{x1:start,x2:end,y1:y(f,1),y2:y(f,1),stroke:'currentColor',opacity:.13})
  for (const n of new Set([0,Math.round(left/2),left])) axis(start-font*.45,y(n,left),axisLabel(n),'end')
  for (const n of new Set([0,Math.round(right/2),right])) axis(end+font*.45,y(n,right),axisLabel(n),'start')
  let lastTick = -Infinity
  for (let i=0; i<hours.length;) {
    const date = day.format(hours[i].fromMs)
    let j = i+1
    while (j<hours.length && day.format(hours[j].fromMs)===date) j++
    const mid = start + step*(i+j)/2
    if (mid > start && mid > font*2 && width-mid > font*2 && mid-lastTick >= font*4.8) {
      axis(mid,height+font*2.34,date)
      lastTick = mid
    }
    if (i) shape('line',{x1:x(i-.5),x2:x(i-.5),y1:font,y2:y(0,1),stroke:'currentColor',opacity:.09})
    i = j
  }
  let path = ''
  const isolated: number[] = []
  for (const [i,h] of hours.entries()) {
    const bar = Math.min(step * .79,42)
    if (h.open === null) {
      shape('rect',{x:x(i-.5),y:font,width:step,height,fill:'currentColor',opacity:.15})
    } else {
      const separate = hours[i-1]?.open == null
      path += (separate?'M':'L') + x(i)+' '+y(h.open,right)
      if (separate && hours[i+1]?.open == null) isolated.push(i)
    }
    let n = 0
    for (const [repo,count] of h.merged.entries()) if (count) {
      n += count
      shape('rect',{x:x(i)-bar/2,y:y(n,left),width:bar,height:height*count/left,fill:color(repo)})
    }
  }
  shape('path',{d:path,fill:'none',stroke:'currentColor','stroke-linecap':'round','stroke-linejoin':'round','stroke-width':font*.18})
  for (const i of isolated) shape('circle',{cx:x(i),cy:y(hours[i].open!,right),r:3,fill:'currentColor'})
  const marker = shape('line',{y1:font,y2:y(0,1),stroke:'currentColor',opacity:0})
  return {
    hourAt: (px:number) => Math.floor((px-start)/step),
    select(i:number) {
      marker.setAttribute('x1',String(x(i)))
      marker.setAttribute('x2',String(x(i)))
      marker.setAttribute('opacity',i<0?'0':'.75')
    },
  }
}

function mount({ root, scope, read, signal }: SlotContext) {
  if (signal.aborted) return () => {}
  const view = read('pull-activity')
  const data = view.state === 'ready' ? snapshot(view.value,scope.project) : undefined
  const local = new AbortController()
  let observer: ResizeObserver | undefined
  function dispose() {
    if (local.signal.aborted) return
    local.abort()
    observer?.disconnect()
    root.replaceChildren()
  }
  if (signal.aborted) return () => {}
  signal.addEventListener('abort',dispose,{once:true,signal:local.signal})
  const doc = root.ownerDocument
  function node<T extends keyof HTMLElementTagNameMap>(tag:T, content='') {
    const item = doc.createElement(tag)
    item.textContent = content
    return item
  }
  if (!data) {
    root.replaceChildren(node('p',view.state==='empty' ? 'No pull request history' : 'Pull request history unavailable'))
    return dispose
  }
  const { repositories, hours } = data
  const names = repositories.map(r => r.name)
  const ids = new Set(names).size !== names.length
  const namesFor = (i:number) => ids ? names[i]+' ('+repositories[i].id+')' : names[i]
  const figure = node('figure'), caption = node('figcaption'), chart = node('div'), tip = node('output')
  figure.className = 'aiur-pulls'
  const svg = doc.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('aria-hidden','true')
  const sums = repositories.map(r => r.merged)
  const count = sums.includes(null) ? 'Incomplete history · ' : total(sums)+' merged in '
  caption.append(node('strong',count+hours.length+' h'))
  function legend(value:string, fill:string, line=false) {
    const item = node('span'), swatch = node('i')
    swatch.style.background = fill
    if (line) { swatch.style.height = '.16em'; swatch.style.width = '1.15em' }
    item.append(swatch,node('bdi',value))
    caption.append(item)
  }
  sums.forEach((n,i) => legend(namesFor(i)+' '+(n ?? '—'),color(i)))
  const last = hours.length-1
  legend('Open '+(hours[last].open ?? '—'),'var(--ink)',true)
  if (sums.includes(null)) legend('Gap','var(--dim)')
  chart.tabIndex = 0
  chart.setAttribute('role','slider')
  chart.setAttribute('aria-label','Hourly merges by repository and open pull requests at hour end')
  chart.setAttribute('aria-valuemin','1')
  chart.setAttribute('aria-valuemax',String(last+1))
  tip.hidden = true
  tip.setAttribute('aria-hidden','true')
  chart.append(svg,tip)
  figure.append(node('style',css),caption,chart)
  root.replaceChildren(figure)
  let index = last
  let plot = draw(svg,data,chart.clientWidth)
  function select(i:number, show=true) {
    index = Math.min(last,Math.max(0,i))
    const row = hours[index]
    const from = timestamp(row.fromMs), until = timestamp(row.fromMs+hour)
    const when = from+' – '+(from.split(' ')[0]===until.split(' ')[0] ? until.split(' ')[1] : until)+' UTC'
    const counts = row.merged.map((n,j) => namesFor(j)+' '+(n ?? 'unknown'))
    const details = when+'\n'+counts.join(' · ')+'\nOpen '+(row.open ?? 'unknown')
    chart.setAttribute('aria-valuenow',String(index+1))
    chart.setAttribute('aria-valuetext',details.replaceAll('\n',', '))
    tip.style.left = index < last/2 ? 'auto':'2%'
    tip.style.right = index < last/2 ? '2%':'auto'
    tip.textContent = details
    tip.hidden = !show
    plot.select(show ? index:-1)
  }
  select(last,false)
  const options = {signal:local.signal}
  function inspect(e:PointerEvent) {
    const box = chart.getBoundingClientRect()
    if (box.width) select(plot.hourAt((e.clientX-box.left) * chart.clientWidth/box.width))
  }
  chart.addEventListener('focus',()=>select(index),options)
  chart.addEventListener('blur',()=>select(index,false),options)
  chart.addEventListener('pointerdown',e=>{
    if (e.pointerType==='touch') chart.focus?.({ preventScroll:true })
    inspect(e)
  },options)
  chart.addEventListener('pointermove',inspect,options)
  chart.addEventListener('pointerleave',e=>{ if(e.pointerType==='mouse') select(index,false) },options)
  chart.addEventListener('keydown',e=>{
    if (e.key === 'Escape' && !tip.hidden) { e.stopPropagation(); select(index,false); return }
    const next = new Map([['Home',0],['End',last],['ArrowLeft',index-1],['ArrowDown',index-1],
      ['ArrowRight',index+1],['ArrowUp',index+1]])
    if (next.has(e.key)) { e.preventDefault(); select(next.get(e.key)!) }
  },options)
  const Resize = doc.defaultView?.ResizeObserver
  if (Resize) {
    observer = new Resize(()=>{
      if (local.signal.aborted) return
      plot = draw(svg,data,chart.clientWidth)
      plot.select(tip.hidden ? -1:index)
    })
    observer.observe(chart)
  }
  return dispose
}

/** Build panel over the current project's authorized pull-activity snapshot. Supply the result of Analytics pullFlow. */
export const pullActivity = { id:'Pull requests', slot:'panel', version:'1', mount } satisfies Contribution
