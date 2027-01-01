import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eligible, nextOffer, offers, policy } from './plan.mjs'

const [a,b,c] = offers().filter(t => !t.needs.length)
const user = {id:57}
const base = 'c'.repeat(40)
const key = t => String(t.issue)
const page = [a,b,c].map(({issue:number,title}) => ({
  number, title, state:'open', locked:false, updated_at:'2027-01-01T04:00:00Z',
  labels:[{name:'donate:open'},{name:'priority:2'}], comments:0, assignees:[]
}))
const menu = { project:'aiur',queue:'aiur/v1',revision:'v5',base,mode:'pickup',
  priorities:Object.fromEntries(page.map(t=>[t.number,2])), order:[b,a,c].map(key), holds:[],
  dependencies:{},conflicts:[],claims:[] }
const host = (pulls=[],changes=[]) => path => {
  if (path.startsWith('issues?')) return page
  if (path.startsWith('pulls?')) return pulls
  if (path.includes('blocked_by')) return []
  if (path === 'pulls/20/files?per_page=100') return changes
  if (path === 'pulls/20') return pulls[0]
  const row = page.find(r => path==='issues/'+r.number)
  if (row) return row
  throw Error('Unexpected request '+path)
}
const choose = (patch={}, get=host()) => nextOffer(user,get,policy,{...menu,...patch})

test('read actual queue rank, skip open prerequisites and holds, preserve an independent pick', async () => {
  assert.equal((await choose()).task.issue,b.issue)
  assert.equal((await choose({dependencies:{[key(b)]:[c.issue]}})).task.issue,a.issue)
  assert.equal((await choose({holds:[key(b),key(a)]})).task.issue,c.issue)
  assert.equal(await choose({mode:'planning'}),undefined)
  assert.equal(await choose({holds:menu.order}),undefined)
})

test('an old, partial, ambiguous or cyclic queue cannot authorize another choice', async () => {
  for(const change of [
    {order:[key(a),key(a)]}, {queue:'different'}, {holds:['900000']},
    {dependencies:{[key(a)]:[999]}},
    {dependencies:{[key(a)]:[b.issue],[key(b)]:[a.issue]}},
    {priorities:{...menu.priorities,[key(b)]:1}},
    {claims:null}, {revision:''},
  ]) await assert.rejects(choose(change))
})

test('the only existing pull changes a listed file without mentioning the issue',async ()=>{
  const pulls=[{number:20,title:'Fix one test',head:{ref:'another-fix',sha:base}}]
  for(const changes of [[{filename:b.files[0]}],[{filename:'renamed',previous_filename:b.files[0]}]]){
    const get=host(pulls,changes)
    assert.equal((await choose({},get)).task.issue,a.issue)
    await assert.rejects(eligible(b,user,get),/overlap/)
    await eligible(b,user,get,policy,20)
  }
  await assert.rejects(choose({},host(pulls,Array(100).fill({filename:'unrelated'}))))
})
