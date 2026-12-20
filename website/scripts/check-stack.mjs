import assert from 'node:assert/strict'
import { interfaces, work, foundations, examples } from '../src/home/stack-map.js'

export function checkStack(ids) {
  const groups = [interfaces, ...work, ...foundations]
  const overview = new Set(groups.flatMap(g => g.first))
  const locations = groups.flatMap(g => [...g.first, ...g.more])
  assert.deepEqual(locations.sort(), [...ids].sort(), 'Place each component in the stack exactly once')
  assert.deepEqual(examples.map(([id]) => id).sort(), [...ids].sort(), 'One trace per component')
  assert.equal(new Set(groups.map(g => g.title)).size, groups.length, 'Distinct stack labels')
  for (const group of groups) assert(group.first.length, group.title + ' needs a visible entry point')
  for (const [id, { peers, caption }] of examples) {
    assert(caption.trim() && caption.length <= 120, id + ' needs a short explanation')
    assert(!peers.includes(id) && peers.length && new Set(peers).size === peers.length, id + ' trace')
    for (const other of peers) assert(ids.has(other), id + ' points to missing ' + other)
    if (overview.has(id)) assert(peers.some(p => overview.has(p)), id + ' has no visible partner in Overview')
  }
}
