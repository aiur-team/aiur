import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { snapshot } from './examples/build/owner.mts'
import { mountBuild } from './src/build.ts'
import { buildList } from './src/build-list.ts'
import { controls, filterBoard } from './src/build-controls.ts'
import { simulatedDOM } from './test/simulated-dom.ts'

test('Ticket combines backlog, in-progress and held work in List without granting access to stale rows',async t=>{
  const root=simulatedDOM(t)
  const frame=await snapshot({planningInput,projectPlanning})
  let retired=false
  const board=mountBuild(root as unknown as HTMLElement,{
    binding:frame.binding, path:'/build', signal:new AbortController().signal, now:()=>frame.now,
    current:()=>frame.stamp, view:'List', views:{List:buildList()},
    read(scope) {
      const answer=frame.answers.find(({result})=>isDeepStrictEqual(result.state.scope,scope))
      if (answer && retired && scope.queueHeld) return {...answer,stamp:{...answer.stamp,grantRevision:'old'}}
      return answer ?? null
    },
  })
  if (board==='invalidRoute') assert.fail('Expected List')
  t.after(board.dispose)
  const ids=()=>root.querySelectorAll('.lr').flatMap(row=>row.dataset.id ? [row.dataset.id] : [])
  function pick(title:string) {
    root.all().find(item=>item.dataset.g==='ticket')!.dispatchEvent(new Event('click'))
    const option=root.querySelectorAll('.bd-opt').find(item=>item.textContent===title)
    assert(option,'Missing Ticket option '+title)
    option.dispatchEvent(new Event('click'))
  }
  pick('Not queued')
  assert.deepEqual(ids(),['1','7'])
  pick('In progress')
  assert.deepEqual(ids(),['5','1','7'])
  assert.equal(root.querySelector('.lr-live')!.querySelector('.lst')!.textContent,'Paused')
  pick('Held')
  assert.deepEqual(ids(),['5','3','1','7'])
  retired=true
  assert.equal(board.refresh(),false)
  assert.deepEqual(ids(),[])
})

test('Queued needs a known rank and an unblocked, unheld plan. It never renumbers a filtered ticket',async()=>{
  const initial=await snapshot({planningInput,projectPlanning})
  const next=await snapshot({planningInput,projectPlanning},true)
  const {filters}=controls('List')
  filters.set('Ticket',new Set(['queued']))
  const unavailable=()=>assert.fail('A section filter must use only the held projection')
  const select=()=>filterBoard(next.answers[0].result,filters,unavailable,()=>({}))!.board
  assert.deepEqual(filterBoard(initial.answers[0].result,filters,unavailable,()=>({}))!.board.sections.plan,[])
  assert.deepEqual(select().sections.plan.map(row=>[row.id,row.qpos]),[['1',2]])
  const row=next.answers[0].result.sections.plan[1]
  row.blocked=null
  assert.deepEqual(select().sections.plan,[])
})

test('mixed Ticket choices intersect with lane and model and retain only visible dependency links',async()=>{
  const frame=await snapshot({planningInput,projectPlanning})
  const {filters}=controls('List')
  filters.set('Ticket',new Set(['notQueued','inProgress','blocked']))
  filters.set('Lane',new Set(['docs']))
  const select=()=>filterBoard(frame.answers[0].result,filters,
    scope=>frame.answers.find(({result})=>isDeepStrictEqual(scope,result.state.scope))?.result,
    ()=>({Model:'Aurora'}))!.board
  const visible=select()
  assert.deepEqual(visible.sections.plan.map(row=>[row.id,row.qpos,row.dependency]),[['2',2,'outside']])
  assert.deepEqual(visible.sections.plan[0].deps,[])
  assert.deepEqual(visible.sections.nq,[])
  assert.deepEqual(visible.sections.now,[])
  filters.set('Lane',new Set(['general']))
  filters.set('Model',new Set(['Aurora']))
  assert.deepEqual(Object.values(select().sections).flat().map(row=>row.id),['5'])
})

test('A full Kanban card with only a run reader names its progress until that reading expires',async t=>{
  const root=simulatedDOM(t)
  const frame=await snapshot({planningInput,projectPlanning})
  let reads=0
  const board=mountBuild(root as unknown as HTMLElement,{
    binding:frame.binding, path:'/build', signal:new AbortController().signal, now:()=>frame.now,
    current:()=>frame.stamp, read:()=>frame.answers[0],
    runs:{pin:()=>frame.assigned, read(){reads++;return frame.evidence}},
  })
  if (board==='invalidRoute') assert.fail('Expected the authorized Build page')
  t.after(board.dispose)
  const active=()=>root.querySelector('.bd-card.now')!
  const label=active().querySelector('.bd-in')!.title
  assert.match(label,/Paused.*4s.*42%/)
  assert.equal(active().getAttribute('role'),'group')
  assert.equal(active().getAttribute('aria-label'),label)
  assert.equal(Reflect.get(active(),'tabIndex'),undefined)
  assert.equal(reads,1)
  frame.evidence.source.freshness='stale'
  assert(board.refresh())
  assert.equal(active().getAttribute('role'),null)
  assert.equal(active().getAttribute('aria-label'),null)
  assert.doesNotMatch(active().querySelector('.bd-in')!.title,/4s|42%/)
  assert.equal(reads,2)
})

test('Kanban shares an authorized model without a percentage and forgets it on refresh',async t => {
  const root = simulatedDOM(t)
  const frame = await snapshot({ planningInput,projectPlanning })
  const life = new AbortController()
  const { evidence, assigned } = frame
  let reads = 0, model = 'Aurora'
  const board = mountBuild(root as unknown as HTMLElement,{
    binding:frame.binding, path:'/build', signal:life.signal, now:()=>frame.now,
    current:()=>frame.stamp, read:()=>frame.answers[0],
    runs:{
      pin:()=>assigned,
      read() {
        reads++
        return { ...evidence, model, source:{ ...evidence.source, progress:null } }
      },
    },
  })
  if (board === 'invalidRoute') assert.fail('Expected the authorized Build page')
  t.after(board.dispose)
  const row = () => root.querySelector('.bd-card.now')!
  const details = () => row().querySelector('.bd-in')!.title
  const badge = () => root.querySelector('.bd-ag')
  assert.equal(row().querySelector('.kb-meta')?.textContent,'Aurora')
  assert.equal(root.querySelectorAll('.bd-ag').length,1)
  assert.equal(badge()?.getAttribute('aria-hidden'),'true')
  assert.equal(badge()?.title,'Aurora · Paused')
  assert.equal(badge()?.querySelector('.ax-mono')?.textContent,'A')
  assert.match(details(),/Paused.*Model Aurora/)
  assert.doesNotMatch(details(),/Running|%|sample-run/)
  assert.equal(row().querySelector('.bd-bar,.bd-cx'),null)
  assert.equal(reads,1)
  model = 'untrusted\nlabel'
  assert(board.refresh())
  assert.equal(row().querySelector('.kb-meta')?.textContent,'general')
  assert.doesNotMatch(details(),/Model|Aurora|untrusted/)
  assert.equal(badge(),null)
  model = 'Sol'
  evidence.key.attempt = 'replaced'
  assert(board.refresh())
  assert.doesNotMatch(details(),/Sol|Model/)
  assert.equal(badge(),null)
  assert.equal(reads,3)
  evidence.key.attempt = assigned.attempt
  model = '🛰 Operator'
  assert(board.refresh())
  assert.equal(badge()?.querySelector('.ax-mono')?.textContent,'🛰')
  evidence.source.freshness = 'stale'
  assert(board.refresh())
  assert.equal(badge(),null)
  assert.doesNotMatch(details(),/Operator|Model/)
  assert.equal(reads,5)
  evidence.source.freshness = 'fresh'
  assert(board.refresh())
  assert.equal(badge()?.title,'🛰 Operator · Paused')
  assert.equal(reads,6)
  life.abort()
  assert.equal(root.querySelector('.kb'),null)
  assert.equal(badge(),null)
})

test('one Detail control changes the Kanban cards and keeps the choice at either end',async t => {
  const root = simulatedDOM(t)
  const frame = await snapshot({ planningInput,projectPlanning })
  const board = mountBuild(root as unknown as HTMLElement,{
    binding:frame.binding, path:'/build', signal:new AbortController().signal, now:()=>frame.now,
    current:()=>frame.stamp, read:()=>frame.answers[0],
  })
  if (board === 'invalidRoute') assert.fail('Expected the authorized Build page')
  t.after(board.dispose)
  const press = (key: string) => root.all().find(item => item.dataset.focus === key)!.dispatchEvent(new Event('click'))
  const shown = () => [root.querySelector('.bd-zv')!.textContent, root.querySelectorAll('.bd-card.line').length > 0]
  assert.deepEqual(shown(),['Medium',false])
  for (const [key,...expected] of [['detail:-1','Small',true],['detail:-1','Small',true],['detail:1','Medium',false],['detail:1','Medium',false]] as const) {
    press(key)
    assert.deepEqual(shown(),expected)
    assert.equal((document.activeElement as HTMLElement).dataset.focus,key)
  }
})
