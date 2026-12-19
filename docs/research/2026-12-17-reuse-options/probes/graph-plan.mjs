// Offline research only. See GRAPHS.md for isolated dependency trees and versions.
import assert from 'node:assert/strict'
import {readFileSync, readdirSync, lstatSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve, join} from 'node:path'

const root = resolve(process.argv[2])
const from = (name) => createRequire(join(root, name, 'package.json'))
const {Graph, alg} = from('graphlib')('@dagrejs/graphlib')
const {DirectedGraph} = from('dag')('graphology')
const dag = from('dag')('graphology-dag')
const {createActor, createMachine, assign} = from('machine')('xstate')
const file = new URL('../../2026-12-15-aiur-v1-component-review/implementation/graph.json', import.meta.url)
const {tickets} = JSON.parse(readFileSync(file, 'utf8'))
const ids = tickets.map(t => t.id)
const edges = tickets.flatMap(t => t.depends_on.map(parent => [parent, t.id]))
const waves = Object.values(Object.groupBy(tickets, t => t.phase)).map(rows => rows.map(t => t.id).sort())
assert.deepEqual([ids.length, edges.length], [285, 383])

// Independent control. Each pass releases a whole level. Never infer eligibility from this.
function breadth(nodes, links) {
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

function project(nodes, links) {
  const a = new Graph({directed:true})
  const b = new DirectedGraph()
  for (const v of nodes) { a.setNode(v); b.addNode(v) }
  for (const [u, v] of links) { a.setEdge(u, v); b.mergeDirectedEdge(u, v) }
  return [a,b]
}
function compare(nodes, links) {
  const [a,b] = project(nodes, links)
  assert.deepEqual([a.edgeCount(), b.size], [edges.length, edges.length])
  assert.deepEqual(breadth(nodes, links), waves)
  assert.equal(dag.hasCycle(b), false)
  assert.deepEqual(alg.findCycles(a), [])
  const order = alg.topsort(a)
  const depth = new Map()
  for (const v of order) depth.set(v, 1 + Math.max(0, ...a.predecessors(v).map(x => depth.get(x))))
  const byDepth = Object.values(Object.groupBy(order, v => depth.get(v)))
  const generated = dag.topologicalGenerations(b)
  assert.deepEqual(byDepth.map(x => x.toSorted()), waves)
  assert.deepEqual(generated.map(x => x.toSorted()), waves)
  return [order, generated.flat()]
}
const forward = compare(ids, edges)
const backwards = compare(ids.toReversed(), edges.toReversed())
compare(ids, [...edges, edges[0]])
console.log(ids.length, 'tickets,', edges.length, 'edges. Wave sizes:', waves.map(w => w.length).join(','))
console.log('Changed raw order after reversed input [graphlib, Graphology]:',
  forward.map((a,i) => a.some((v,j) => backwards[i][j] !== v)))

const missing = [['a','unknown']]
assert.throws(() => breadth(['a'],missing), /unknown endpoint/)
const [implicitA, implicitB] = project(['a'], missing)
assert(implicitA.hasNode('unknown') && implicitB.hasNode('unknown'))
assert.throws(() => new DirectedGraph().addDirectedEdge('a','unknown'), /not found|could not find/i)
console.log('setEdge and mergeDirectedEdge both created the undeclared endpoint. Strict add rejected it.')

for (const pairs of [[['a','a']], [['a','b'],['b','a'],['b','c'],['c','b']]]) {
  const nodes = [...new Set(pairs.flat())]
  const [a,b] = project(nodes, pairs)
  assert.throws(() => breadth(nodes, pairs), /cycle/)
  assert.throws(() => alg.topsort(a))
  assert(dag.hasCycle(b))
  assert.throws(() => dag.topologicalGenerations(b))
  const [scc] = alg.findCycles(a)
  assert.deepEqual(scc.toSorted(), nodes)
  const witness = scc.every((v,i) => a.hasEdge(v, scc[(i+1)%scc.length]))
  assert.equal(witness, nodes.length === 1)
  console.log('SCC', scc.join(','), 'forms a closed edge path:', witness)
}

// Round-trip one pending approval. The guard and effect identity are supplied by the caller.
let openings = 0
const machine = createMachine({
  initial:'check',
  context:{round:1, review:'input-1'},
  states:{
    check:{on:{FAIL:{target:'review'}, PASS:{target:'done'}}},
    review:{entry:() => { openings++ }, on:{COMMAND:{
      guard:({context,event}) => context.round < 2 && event.review === context.review,
      target:'check', actions:assign({round:({context}) => context.round + 1})
    }}},
    done:{type:'final'}
  }
})
const first = createActor(machine).start()
first.send({type:'FAIL'})
const snapshot = JSON.parse(JSON.stringify(first.getPersistedSnapshot()))
first.stop()
const restored = createActor(machine, {snapshot}).start()
assert.equal(openings, 1)
restored.send({type:'COMMAND',review:'stale'})
assert.equal(restored.getSnapshot().value, 'review')
restored.send({type:'COMMAND',review:'input-1'})
restored.send({type:'COMMAND',review:'input-1'})
assert.equal(restored.getSnapshot().context.round, 2)
restored.send({type:'FAIL'})
restored.send({type:'COMMAND',review:'input-1'})
assert.equal(restored.getSnapshot().value, 'review')
assert.equal(openings, 2)
restored.stop()
console.log('XState restored without replaying entry. Supplied guard refused stale and over-limit commands.')

// Regular installed bytes, excluding symlinks and npm's generated hidden lock.
function bytes(path) {
  const s = lstatSync(path)
  if (s.isFile()) return s.size
  if (!s.isDirectory()) return 0
  return readdirSync(path).filter(f => f !== '.package-lock.json').reduce((n,f) => n + bytes(join(path,f)), 0)
}
for (const name of ['graphlib','dag','machine','ai-vercel','agents','langgraph','durable','langdb']) {
  const lock = from(name)('./package-lock.json')
  console.log(name, Object.keys(lock.packages).length-1, 'packages,', bytes(join(root,name,'node_modules')), 'bytes')
}
