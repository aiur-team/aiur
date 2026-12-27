import assert from 'node:assert/strict'
import test from 'node:test'
import { pullFlow } from '../group-delivery/src/pulls.ts'
import { pullActivity } from './pulls.ts'
import type { SlotContext } from './shell.ts'

// Simulate layout only. Use EventTarget for the panel lifetime and all keyboard interactions.
class Element extends EventTarget {
  ownerDocument = {
    createElement: (tag: string) => make(tag),
    createElementNS: (_ns: string, tag: string) => make(tag),
  }
  children: Element[] = []
  attrs = new Map<string,string>()
  tag = ''
  textContent = ''
  className = ''
  clientWidth = 780
  hidden = false
  style = {}
  setAttribute(name: string, value: string) { this.attrs.set(name, String(value)) }
  getAttribute(name: string) { return this.attrs.get(name) }
  getBoundingClientRect() { return { left: 24, width: this.clientWidth } }
  append(...children: Element[]) { this.children.push(...children) }
  replaceChildren(...children: Element[]) { this.children = children }
  all(): Element[] { return [this, ...this.children.flatMap(e => e.all())] }
  label() { return this.all().filter(item => item.tag !== 'style').map(e => e.textContent).join(' ') }
  send(type: string, event = {}) { this.dispatchEvent(Object.assign(new Event(type),event)) }
}
function make(tag: string) { const el = new Element(); el.tag = tag; return el }

const hour = 3600000
const project = 'P'
const scope = { actor:'Kim', account:'A', project, repository:'core', grantRevision:'1' }
const route = { view:'Build Order', path:[], filter:'', scrollTop:0, focus:'' }
const flow = {
  project, fromMs:0, untilMs:72*hour,
  repositories:[{ id:'A', name:'Core', merged:232 }, { id:'B', name:'Games', merged:87 }],
  hours:Array.from({ length:72 }, (_, i) => ({
    fromMs:i*hour, merged:[3 + Number(i < 16), 1 + Number(i < 15)], open:i === 0 ? 62 : 28,
  })),
}
function open(value: unknown, state: 'ready'|'empty'|'unavailable' = 'ready') {
  const root = make('section')
  const owner = new AbortController()
  let reads = 0
  const dispose = pullActivity.mount({
    scope, route, root:root as unknown as HTMLElement, signal:owner.signal, generation:2,
    save:() => assert.fail(), navigate:() => assert.fail(),
    read(section) {
      assert.equal(section,'pull-activity')
      reads++
      return state === 'unavailable' ? {state,reason:'private'} : {state,validatedAtMs:1,value}
    },
  } satisfies SlotContext)
  assert.equal(reads,1)
  return { root, dispose, owner, reads:() => reads }
}
const plot = (e: Element) => e.all().find(node => node.getAttribute('role') === 'slider')!

test('the selected project gets one local snapshot, totals and a keyboard reader for every hour', () => {
  const {root,dispose,owner,reads} = open(flow)
  assert.match(root.label(),/319 merged in 72 h.*Core 232.*Games 87.*Open 28/)
  const graph = plot(root)
  graph.send('focus')
  assert.match(graph.getAttribute('aria-valuetext')!,/Core 3.*Games 1.*Open 28/)
  graph.send('keydown',{key:'Home'})
  assert.match(graph.getAttribute('aria-valuetext')!,/00:00.*01:00.*UTC.*Core 4.*Games 2.*Open 62/)
  for (let i=1; i<72; i++) {
    graph.send('keydown',{key:'ArrowRight'})
    assert.equal(graph.getAttribute('aria-valuenow'),String(i+1))
  }
  graph.send('pointerdown',{clientX:24})
  assert.equal(graph.getAttribute('aria-valuenow'),'1')
  assert.equal(reads(),1)
  owner.abort()
  graph.send('keydown',{key:'End'})
  assert.equal(graph.getAttribute('aria-valuenow'),'1')
  assert.equal(root.children.length,0)
  dispose()
})

test('quiet hours keep the open count, partial hours break the path and identify the missing series', () => {
  const {root,dispose} = open({
    project,fromMs:0,untilMs:4*hour,
    repositories:[{id:'a',name:'One',merged:2},{id:'b',name:'Two',merged:null}],
    hours:[{fromMs:0,merged:[0,0],open:1},{fromMs:hour,merged:[0,0],open:1},
      {fromMs:2*hour,merged:[2,null],open:null},{fromMs:3*hour,merged:[0,0],open:0}],
  })
  assert.match(root.label(),/Incomplete.*One 2.*Two .*Open 0.*Gap/)
  const paths = root.all().filter(n => n.tag === 'path').map(n => n.getAttribute('d'))
  assert.ok(paths.some(d => d?.match(/M.*L.*M/)))
  const graph = plot(root)
  graph.send('keydown',{key:'ArrowLeft'})
  assert.match(graph.getAttribute('aria-valuetext')!,/One 2.*Two unknown.*Open unknown/)
  graph.send('keydown',{key:'ArrowLeft'})
  assert.match(graph.getAttribute('aria-valuetext')!,/One 0.*Two 0.*Open 1/)
  dispose()
  assert.equal(root.children.length,0)
})

test('foreign projects, holes, stale totals and unavailable snapshots fail closed', () => {
  for (const value of [null, {}, {...flow,project:'Q'}, {...flow,hours:[]},
    {...flow,hours:new Array(72)}, {...flow,fromMs:1}, {...flow,hours:flow.hours.toReversed()},
    {...flow,repositories:flow.repositories.toReversed()}, {...flow,repositories:flow.repositories.slice(1)},
    {...flow,repositories:flow.repositories.map(repo => ({...repo,merged:99}))},
    ...[{open:-1},{open:null},{merged:[4]},{merged:[null,2]},{merged:[4,NaN]}]
      .map(row => ({...flow,hours:[{...flow.hours[0],...row},...flow.hours.slice(1)]}))]) {
    const {root} = open(value)
    assert.equal(plot(root), undefined)
    assert.doesNotMatch(root.label(),/Core|Games|319/)
  }
  for (const state of ['empty','unavailable'] as const) assert.doesNotMatch(open(flow,state).root.label(),/private|Core/)
})

test('a reader cannot change displayed counts or repository names behind a selected snapshot', () => {
  const current = structuredClone(flow)
  const {root} = open(current)
  current.hours[0].merged[0] = 300
  current.hours[0].open = 600
  const graph = plot(root)
  graph.send('keydown',{key:'Home'})
  assert.match(graph.getAttribute('aria-valuetext')!,/Core 4.*Games 2.*Open 62/)
})

test('an authorized Analytics result is ready to mount. One missing hour stays visible', () => {
  const history = {
    project, count:3, untilMs:3*hour,
    repositories:[{ scope:['factory',project,'core'] as const, name:'Core', spans:[
      {fromMs:0,untilMs:hour,open:['41','42'],events:[{source:'m',kind:'merged' as const,pull:'41',occurredMs:1}]},
      {fromMs:2*hour,untilMs:3*hour,open:[],events:[]},
    ] }],
  }
  const {root} = open(pullFlow(history,scope => scope[1] === project))
  const chart = plot(root)
  chart.send('keydown',{key:'Home'})
  assert.match(chart.getAttribute('aria-valuetext')!,/Core 1.*Open 1/)
  chart.send('keydown',{key:'ArrowRight'})
  assert.match(chart.getAttribute('aria-valuetext')!,/Core unknown.*Open unknown/)
  chart.send('keydown',{key:'ArrowRight'})
  assert.match(chart.getAttribute('aria-valuetext')!,/Core 0.*Open 0/)
  assert.equal(plot(open(pullFlow(history,()=>false)).root),undefined)
})
