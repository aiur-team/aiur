import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {read,root,graph} from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts'
import {current,githubCases} from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/acceptance.mts'

test('The latest GitHub examples reach each affected spec without changing filings',()=>{
  const corrections=read('integration/freshness-clarifications.json')
  const affected=graph.tickets.filter(t=>Object.hasOwn(githubCases,t.id))
  assert.equal(affected.length,Object.keys(githubCases).length)
  assert.equal(new Set(affected.map(t=>t.component)).size,19)
  for(const t of affected) {
    const section=readFileSync(root+'/components/'+t.component+'.md','utf8')
      .split('### '+t.id+'\n')[1].split('\n### ')[0]
    assert(section.includes(githubCases[t.id]),t.id)
    if(!Object.hasOwn(corrections,t.id))continue
    const [original,clarified]=corrections[t.id]
    const filing=readFileSync(root+'/tickets/'+t.id+'.md','utf8')
    assert(filing.includes(original),t.id)
    assert(current(t.id,filing).includes(clarified),t.id)
    assert.deepEqual(section.split('\n').filter(line=>line.startsWith('**Check** ')),
      ['**Check** `'+clarified+'`'],t.id)
  }
  for(const id of ['02-A','02-B','02-C','02-D','17-B','48-B','48-D','59-B','59-C','77-C'])
    assert(Object.hasOwn(corrections,'V1-'+id))
})
