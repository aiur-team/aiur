// Local comparison of sorted planning waves only. No dispatch or model access.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'

// Independent control. Each pass releases a whole level. Never infer eligibility from this.
export function breadth(nodes, links) {
  const next = new Map(nodes.map(id => [id, []]))
  const count = new Map(nodes.map(id => [id, 0]))
  for (const [a, b] of links) {
    assert(next.has(a) && next.has(b), 'unknown endpoint')
    next.get(a).push(b)
    count.set(b, count.get(b) + 1)
  }
  const levels = []
  let current = nodes.filter(id => !count.get(id))
  while (current.length) {
    levels.push(current.sort())
    const released = []
    for (const id of current) for (const child of next.get(id)) {
      count.set(child, count.get(child) - 1)
      if (!count.get(child)) released.push(child)
    }
    current = released
  }
  assert.equal(levels.flat().length, nodes.length, 'cycle')
  return levels
}

export function toLayers(a, order) {
  const depth = new Map()
  for (const v of order) depth.set(v, 1 + Math.max(0, ...a.predecessors(v).map(x => depth.get(x))))
  return Object.values(Object.groupBy(order, v => depth.get(v)))
}

const file = new URL('../../2026-12-15-aiur-v1-component-review/implementation/graph.json', import.meta.url)
const cases = ['direct','graphlib','dag']
const repetitions = 60
const rounds = 12
const orders = ['012','120','201','210','102','021']

function calculator(name, root) {
  if (name === 'direct') return breadth
  const load = createRequire(resolve(root,name,'package.json'))
  if (name === 'graphlib') {
    const {Graph,alg} = load('@dagrejs/graphlib')
    return (ids, edges) => {
      const g = new Graph({directed:true})
      for (const id of ids) g.setNode(id)
      for (const [u,v] of edges) g.setEdge(u,v)
      return toLayers(g,alg.topsort(g)).map(layer => layer.sort())
    }
  }
  assert.equal(name,'dag')
  const {DirectedGraph} = load('graphology')
  const {topologicalGenerations} = load('graphology-dag')
  return (ids, edges) => {
    const g = new DirectedGraph()
    for (const id of ids) g.addNode(id)
    for (const [u,v] of edges) g.addDirectedEdge(u,v)
    return topologicalGenerations(g).map(layer => layer.sort())
  }
}

function worker(root, name, mode, order) {
  const calc = calculator(name, root)
  const {tickets} = JSON.parse(readFileSync(file,'utf8'))
  if (order === 'reverse') {
    tickets.reverse()
    for (const t of tickets) t.depends_on.reverse()
  }
  function compute() {
    const ids = tickets.map(t => t.id)
    const known = new Set(ids)
    assert.equal(known.size,ids.length)
    const edges = []
    for (const t of tickets) for (const parent of new Set(t.depends_on)) {
      assert(known.has(parent))
      edges.push([parent,t.id])
    }
    return JSON.stringify(calc(ids,edges))
  }
  const once = compute()
  if (mode === 'fresh') return process.stdout.write(once)
  // Only reconstruction and calculation over the same in-memory plan are timed here.
  for (let i=0; i<12; i++) assert.equal(compute(), once)
  const out = []
  const start = performance.now()
  for (let i=0; i<repetitions; i++) out.push(compute())
  const elapsed = performance.now() - start
  assert(out.every(value => value === once))
  process.stdout.write(JSON.stringify({result:once,msPerCall:elapsed/repetitions}))
}

function measure(root) {
  const {tickets} = JSON.parse(readFileSync(file,'utf8'))
  assert.equal(tickets.length,285)
  assert.equal(tickets.flatMap(t=>t.depends_on).length,383)
  const expected = JSON.stringify(Object.values(Object.groupBy(tickets, t=>t.phase))
    .map(group=>group.map(t=>t.id).sort()))
  assert.equal(JSON.parse(expected).length,9)
  const rows = []
  for (let i=0; i<rounds; i++) {
    const direction = i < 6 ? 'forward' : 'reverse'
    for (const position of orders[i%6]) {
      const name = cases[Number(position)]
      const row = {round:i+1,direction,name}
      for (const mode of ['fresh','warm']) {
        const start = performance.now()
        const r=spawnSync(process.execPath,[import.meta.filename,root,name,mode,direction], {
          encoding:'utf8',timeout:30000
        })
        const ms = performance.now()-start
        if (r.error) throw r.error
        assert.equal(r.status,0,r.stderr)
        const result = mode === 'warm' ? JSON.parse(r.stdout) : {result:r.stdout}
        assert.equal(result.result,expected)
        row[mode] = Number((mode === 'warm' ? result.msPerCall : ms).toFixed(4))
      }
      rows.push(row)
    }
  }
  return {runtime:process.version, platform:process.platform, arch:process.arch, repetitions, rows}
}

function report(data) {
  assert.equal(data.rows.length,rounds*cases.length)
  assert.equal(data.repetitions,repetitions)
  data.rows.forEach((r,i) => {
    const block = Math.floor(i/cases.length)
    assert.equal(r.name, cases[Number(orders[block%6][i%3])])
    assert.equal(r.round, block+1)
    assert.equal(r.direction, block<6 ? 'forward' : 'reverse')
    assert([r.fresh,r.warm].every(n=>Number.isFinite(n) && n>0))
  })
  for (const mode of ['fresh','warm']) {
    const direct = data.rows.filter(r=>r.name==='direct')
    for (const name of cases) {
      const values = data.rows.filter(r=>r.name===name)
      assert.equal(values.length,rounds)
      const samples = values.map((r,i)=>{
        assert(r.round===i+1 && r.direction===direct[i].direction && r[mode]>0)
        return r[mode]
      })
      const slower = samples.filter((ms,i)=>ms>direct[i][mode]).length
      samples.sort((a,b)=>a-b)
      const median = (samples[rounds/2-1]+samples[rounds/2])/2
      console.error(mode,name,'median',median.toFixed(3),'ms, span',samples[0],samples.at(-1),'slower than direct',slower,'of',rounds)
    }
  }
}

if (process.argv[1]===import.meta.filename) {
  const [root,name,mode,order] = process.argv.slice(2)
  if (root==='--report') report(JSON.parse(readFileSync(name,'utf8')))
  else if (mode) worker(root,name,mode,order)
  else {
    const data = measure(root)
    report(data)
    const {rows,...meta} = data
    const body = rows.map(r=>JSON.stringify(r)).join(',\n    ')
    console.log(JSON.stringify(meta).slice(0,-1)+',\n  "rows":[\n    '+body+'\n  ]\n}')
  }
}
