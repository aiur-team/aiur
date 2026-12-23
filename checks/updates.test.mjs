import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { catalog, groupLookup } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/groups.mts'
import { updateChecks, routeFixture } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/route-checks.mts'
import { beforeUpdates, beforeLanding as linked } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/receipt.mts'

const root = new URL('../docs/research/2026-12-15-aiur-v1-component-review/implementation/', import.meta.url)
const read = file => readFileSync(new URL(file, root),'utf8')
const proposal = read('../../../spec/updates.md')

test('Updates has a separate project scope and reuses existing delivery paths', () => {
  const {category,members,capability} = catalog.find(g=>g.name==='Updates')
  assert.equal(category,'extend')
  assert.deepEqual(members,[])
  assert.deepEqual(capability.uses,['group-triggers','research-spike','request'])
  assert.equal(capability.ticket,9419)
  assert.equal(capability.spec,'docs/spec/updates.md')
  assert.match(groupLookup('updates'), /#9419/)
  for (const title of ['Check for changes','Who owns a dependency?','Investigate a change','Ask the owner','Merge policy','Agent brief']) {
    assert.ok(proposal.includes('\n## '+title+'\n'), title)
  }
  const settings = proposal.split('```yaml\n')[1].split('```')[0]
  assert.match(settings, /enabled: false/)
  assert.match(settings, /dependencies: auto/)
  assert.match(settings, /routine: report/)
  assert.match(settings, /merge:\n    security: human\n    routine: human\n    feature: human/)
  assert.match(proposal,/Dependabot.+covers this scope/)
  assert.match(proposal,/Unknown, stale or conflicting ownership.+read-only/)
})

test('update handoffs append only scoped evidence to parked tasks', () => {
  const tickets=JSON.parse(read('graph.json')).tickets
  const changed=linked.flatMap((row,i)=>{
    const prior=beforeUpdates[i]
    if (prior===row) return []
    const ticket=tickets[i]
    const f=routeFixture(ticket.id,updateChecks)
    assert.deepEqual({...row,body:prior.body},prior)
    assert.match(prior.body,/Parked for research/)
    assert.ok(row.body.startsWith(prior.body))
    assert.ok(row.body.slice(prior.body.length).includes(f.href))
    const anchors=read(f.file).split('\n').filter(s=>s.startsWith('## ')).map(s=>s.slice(3).toLowerCase().replaceAll(' ','-'))
    assert.ok(anchors.includes(f.anchor),f.href)
    assert.ok(read('components/'+ticket.component+'.md').includes(f.check))
    return [ticket.id]
  })
  assert.deepEqual(changed.sort(), Object.keys(updateChecks).sort())
})
