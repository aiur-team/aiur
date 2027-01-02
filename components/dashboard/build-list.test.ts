import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import * as planning from '../build-activity-board/src/planning.ts'
import { snapshot as runSnapshot } from '../run-snapshots/src/snapshot.ts'
import { snapshot } from './examples/build/owner.mts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { mountBuild, type BuildBinding, type BuildStamp } from './src/build.ts'
import { buildList } from './src/build-list.ts'
import type { RunReads } from './src/build-readings.ts'
import type { Ticket } from './src/build-board.ts'

type Proof = ReturnType<RunReads['read']>
type Case = { flags?: Partial<Ticket>, model?: string, phase?: 'running' | 'waiting', missing?: boolean }
type Setup = { withRuns?: boolean, run?: typeof runSnapshot, prepare?(frame: { binding: BuildBinding, stamp: BuildStamp }): void }

// Keep the example's paused ticket and Run Snapshot for the first case. Additional live rows are synthetic.
async function display(t: TestContext, cases: Case[], { withRuns = true, run, prepare }: Setup = {}) {
  const root = simulatedDOM(t)
  const frame = await snapshot(planning, false, 0, 1, { run })
  prepare?.(frame)
  const answer = frame.answers[0]
  const live = answer.result.sections.now[0]
  const samples = new Map<string,Proof>()
  answer.result.sections.now = cases.map(({ flags, model, phase, missing }, index) => {
    const id = index ? String(10+index) : live.id
    const source = { ...frame.evidence.source,phase:phase ?? frame.evidence.source.phase }
    const key = { ...frame.assigned,ticket:id,run:'run-' + id }
    samples.set(id,missing ? null : { ...frame.evidence,key,model,source })
    return { ...live,provider:'internal-provider',...flags,id,identity:{ ...live.identity,id } }
  })
  const pins: string[] = []
  const reads: string[] = []
  const runs: RunReads | undefined = withRuns ? {
    pin({id}) { pins.push(id); return { ...frame.assigned,ticket:id,run:'run-' + id } },
    read({ticket}) { reads.push(ticket); return samples.get(ticket) ?? null },
  } : undefined
  const life = new AbortController()
  const board = mountBuild(root as unknown as HTMLElement,{
    path:'/build',binding:frame.binding,signal:life.signal,now:()=>frame.now,current:()=>frame.stamp,
    read:()=>answer,view:'List',views:{List:buildList(runs)},runs,
  })
  if (board === 'invalidRoute') assert.fail('List not mounted')
  t.after(board.dispose)
  const row = (id: string) => root.querySelectorAll('.lr').find(el=>el.dataset.id===id)!
  const state = (id: string) => row(id).querySelector('.lst')!.textContent
  const agent = (id: string) => row(id).querySelector('.c-ag')!.children[0].textContent
  const worker = (id: string) => row(id).querySelector('.lst-worker')?.textContent
  const summary = () => root.querySelector('.lr-live')!.querySelector('.lh')!.children[1].textContent
  return { root,row,state,agent,worker,summary,samples,pins,reads,runs,refresh:board.refresh,live:answer.result.sections.now }
}

test('List counts each visible ticket by its displayed state and uses the authorized model', async t=>{
  const open = {paused:false}
  const {row,state,agent,summary,pins,reads} = await display(t,[
    {model:'Atlas'},
    {flags:open,model:'Nova'},
    {flags:open,phase:'running'},
    {flags:{...open,blocked:true,stalled:true},phase:'running'},
    {flags:{...open,stalled:true},phase:'running'},
    {flags:{...open,queueHeld:true,blocked:true}},
    {flags:open,missing:true},
  ])
  assert.equal(agent('5'),'Atlas')
  assert.equal(agent('11'),'Nova')
  assert.match(row('11').getAttribute('aria-label')!,/Waiting · Nova/)
  assert.equal(agent('12'),'Model unknown')
  assert.equal(agent('16'),'—')
  assert.deepEqual(pins,['5','11','12','13','14','15','16'])
  assert.deepEqual(reads,pins)
  assert.deepEqual(pins.map(state),['Paused','Waiting','Running','Blocked','Stalled','Held','Unknown'])
  assert.equal(summary(),'1 running · 1 waiting · 1 paused · 1 held · 1 blocked · 1 stalled · 1 state unknown')
  assert.deepEqual(['1','4','6'].map(agent),['—','—','—'])
  assert.deepEqual(['1','4','6'].map(state),['Not queued','Unranked','Closed'])
})

test('without a run reader, keep known holds and leave unconfirmed work unknown', async t=>{
  const {state,agent,worker,summary} = await display(t,[{}, {flags:{paused:false}}],{withRuns:false})
  assert.equal(worker('5'),undefined)
  assert.equal(state('5'),'Paused')
  assert.equal(state('11'),'Unknown')
  assert.equal(summary(),'0 running · 1 paused · 1 state unknown')
  assert.equal(agent('5'),'—')
  assert.equal(agent('11'),'—')
})

for (const field of ['instance','activityRevision'] as const) {
  for (const form of ['plain','class getter','hidden']) {
    function present(stamp: BuildStamp) {
      if (form === 'plain') return stamp
      const rest = { ...stamp }, value = rest[field]
      delete rest[field]
      if (form === 'hidden') return Object.defineProperty(rest,field,{value})
      return Object.assign(new class { get [field]() { return value } },rest)
    }

    test(`List keeps a matching host and run with ${form} ${field}`, async t=>{
      const h = await display(t,[{model:'Atlas'}],{
        prepare(frame) { frame.stamp = present(frame.stamp) },
      })
      assert(h.row('5'),'current host agrees with the plain board answer')
      assert.equal(h.agent('5'),'Atlas')
      const proof = h.samples.get('5')!
      proof.stamp = present(proof.stamp)
      assert(h.refresh())
      assert.equal(h.agent('5'),'Atlas')
      assert.equal(h.row('5').querySelector('.bd-bar')!.getAttribute('aria-valuenow'),'42')
    })

    test(`List hides only the other run with ${form} ${field}`, async t=>{
      const h = await display(t,[{model:'Atlas'},{model:'Nova'}],{
        prepare(frame) {
          // The fixture shares one stamp between the current host, board answer and run readings.
          delete frame.stamp[field]
          if (field === 'instance') delete frame.binding.instance
        },
      })
      const proof = h.samples.get('5')!
      proof.stamp = present({ ...proof.stamp,[field]:'other' })
      assert(h.refresh())
      assert.equal(h.agent('5'),'—')
      assert.equal(h.row('5').querySelector('.bd-bar'),null)
      assert.equal(h.agent('11'),'Nova')
      assert.equal(h.row('11').querySelector('.bd-bar')!.getAttribute('aria-valuenow'),'42')
    })
  }
}

test('List accepts a class-backed binding', async t=>{
  const h = await display(t,[{model:'Atlas'}],{
    prepare(frame) {
      const { actor,instance,...rest } = frame.binding
      frame.binding = Object.assign(new class {
        get actor() { return actor }
        get instance() { return instance }
      },rest)
    },
  })
  assert.equal(h.agent('5'),'Atlas')
})

for (const form of ['plain','class getter','hidden','unrelated getter']) {
  test(`List passes only the full ticket identity to the run reader · ${form}`, async t=>{
    const h = await display(t,[{model:'Atlas'}])
    const ticket = h.live[0], expected = { ...ticket.identity }
    const { generation,grant,...rest } = expected
    let unrelated = 0
    if (form === 'class getter') ticket.identity = Object.assign(new class {
      get generation() { return generation }
      get grant() { return grant }
    },rest)
    if (form === 'hidden') Object.defineProperties(ticket.identity,{
      generation:{enumerable:false}, grant:{enumerable:false},
    })
    if (form === 'unrelated getter') Object.defineProperty(ticket.identity,'unused',{
      enumerable:true, get() { unrelated++ },
    })
    const seen: Ticket['identity'][] = [], { pin } = h.runs!
    h.runs!.pin = key => {
      seen.push(key)
      return key.generation === generation && key.grant === grant ? pin(key) : null
    }
    assert(h.refresh())
    assert.equal(h.agent('5'),'Atlas')
    assert.equal(h.row('5').querySelector('.bd-bar')!.getAttribute('aria-valuenow'),'42')
    assert.equal(unrelated,0)
    assert.notEqual(seen[0],ticket.identity)
    assert.deepEqual(seen,[expected])
  })
}

test('List reads the assigned attempt and run stamp once without inspecting other properties', async t=>{
  const {runs,samples,refresh,agent} = await display(t,[{model:'Atlas'}])
  const proof = samples.get('5')!, { stamp,key } = proof
  let attempts = 0, instances = 0, unrelated = 0
  const pin = Object.defineProperty({ ...key },'attempt',{enumerable:false,get() { attempts++; return key.attempt }})
  runs!.pin = () => pin
  proof.key = Object.defineProperty({ ...key },'attempt',{enumerable:false})
  proof.stamp = { ...stamp, get instance() { instances++; return stamp.instance } }
  for (const item of [pin,proof.key,proof.stamp]) {
    Object.defineProperty(item,'unused',{enumerable:true,get() { unrelated++ }})
  }
  assert(refresh())
  assert.equal(agent('5'),'Atlas')
  assert.deepEqual([attempts,instances,unrelated],[1,1,0])
  proof.key.attempt = 'prior'
  assert(refresh())
  assert.equal(agent('5'),'—')
})

test('a failed run read hides only its own detail until the next good paint', async t=>{
  const {runs,refresh,agent,row} = await display(t,[{model:'Atlas'},{model:'Nova'}])
  const { read } = runs!
  runs!.read = key => {
    if (key.ticket === '5') throw Error('Offline')
    return read(key)
  }
  assert(refresh())
  assert.equal(agent('5'),'—')
  assert.equal(row('5').querySelector('.bd-bar'),null)
  assert.equal(agent('11'),'Nova')
  runs!.read = read
  assert(refresh())
  assert.equal(agent('5'),'Atlas')
})

test('a model filter also narrows the Live tally and keeps zero running visible', async t=>{
  const {root,row,summary} = await display(t,[
    {model:'Atlas',phase:'waiting'},{model:'Nova',flags:{paused:false},phase:'running'},
  ])
  root.all().find(el=>el.dataset.g==='agent')!.dispatchEvent(new Event('click'))
  assert.deepEqual(root.querySelectorAll('.bd-opt').map(el=>el.textContent),['Paused','Running'])
  root.all().find(el=>el.dataset.g==='model')!.dispatchEvent(new Event('click'))
  root.querySelectorAll('.bd-opt').find(el=>el.textContent==='Atlas')!.dispatchEvent(new Event('click'))
  assert.equal(row('11'),undefined)
  assert.equal(summary(),'0 running · 1 paused')
})

test('Build stops showing a live worker at the recorded end, even without an exit code', async t=>{
  for (const [offset, expected] of [[1,'Running'],[0,'Unknown']] as const) {
    const { row,state,agent,reads } = await display(t,[{flags:{paused:false},model:'Atlas'}],{
      run(input) {
        const events = input.events.map(event => event.kind === 'wait' ? { ...event,kind:'resume' } : event)
        return runSnapshot({ ...input,events,terminal:{scope:input,position:input.through+offset,exit:null} })
      },
    })
    assert.equal(state('5'),expected)
    assert.equal(agent('5'),offset ? 'Atlas' : '—')
    assert.equal(row('5').querySelector('.bd-bar')?.getAttribute('aria-valuenow'),offset ? '42' : undefined)
    if (!offset) assert.doesNotMatch(row('5').getAttribute('aria-label')!,/Running|42%|Atlas/)
    assert.deepEqual(reads,['5'])
  }
})

test('fresh paints clear old models, progress and run state when evidence is lost', async t=>{
  const {row,state,agent,summary,samples,refresh} = await display(t,[{flags:{paused:false},model:'Atlas'}])
  const proof = samples.get('5')!
  assert.equal(state('5'),'Waiting')
  assert.equal(row('5').querySelector('.bd-bar')!.getAttribute('aria-valuenow'),'42')
  for (const invalid of [
    {...proof,stamp:{...proof.stamp,grantRevision:'other'}},
    {...proof,stamp:Object.defineProperty({...proof.stamp},'instance',{get() { throw Error('Offline') }})},
    {...proof,key:{...proof.key,attempt:'later'}},
    {...proof,source:{...proof.source,freshness:'stale' as const}},
    {...proof,expiresAtMs:proof.expiresAtMs-1},
    {...proof,source:{...proof.source,exit:0}},
    {...proof,source:{...proof.source,terminalRecorded:undefined}},
    null,
  ]) {
    samples.set('5',invalid)
    assert(refresh())
    assert.equal(state('5'),'Unknown')
    assert.equal(summary(),'0 running · 1 state unknown')
    assert.equal(agent('5'),'—')
    assert.doesNotMatch(row('5').getAttribute('aria-label')!,/Atlas|internal-provider/)
    assert.equal(row('5').querySelector('.bd-bar'),null)
  }
  samples.set('5',{...proof,model:'bad\nname',source:{...proof.source,progress:null}})
  assert(refresh())
  assert.equal(state('5'),'Waiting')
  assert.equal(agent('5'),'Model unknown')
})

test('a paused ticket shows whether its worker is running or waiting, separately from its state', async t=>{
  const {row,state,agent,worker,summary,pins,reads} = await display(t,[
    {model:'Atlas',phase:'running'},
    {model:'Nova',phase:'waiting'},
    {flags:{blocked:true,stalled:true,queueHeld:true},phase:'running'},
    {missing:true},
    {flags:{paused:false},phase:'running'},
    {flags:{paused:false,stalled:true},phase:'running'},
  ])
  assert.deepEqual(pins.map(worker),['Worker running','Worker waiting','Worker running',undefined,undefined,undefined])
  assert.deepEqual(pins.map(state),['Paused','Paused','Paused','Paused','Running','Stalled'])
  assert.match(row('5').getAttribute('aria-label')!,/ · Paused · Worker running · Atlas$/)
  assert.match(row('11').getAttribute('aria-label')!,/ · Paused · Worker waiting · Nova$/)
  assert.match(row('13').getAttribute('aria-label')!,/ · Paused · —$/)
  assert(!row('5').querySelector('.lst')!.querySelector('.lst-worker'),'The cue stays outside the state')
  assert.equal(agent('5'),'Atlas')
  assert.equal(summary(),'1 running · 4 paused · 1 stalled')
  assert.deepEqual(reads,pins)
  assert.equal(new Set(reads).size,6)
})

test('a paused ticket follows a new phase and keeps only its state once the evidence is unusable', async t=>{
  const {row,state,agent,worker,summary,samples,refresh} = await display(t,[{model:'Atlas',phase:'running'}])
  const proof = samples.get('5')!
  const { source,stamp,key } = proof
  for (const invalid of [
    {...proof,stamp:{...stamp,grantRevision:'retired'}},
    {...proof,key:{...key,attempt:'later'}},
    {...proof,source:{...source,freshness:'stale' as const}},
    {...proof,source:{...source,coverage:'partial' as const}},
    {...proof,source:{...source,phase:null}},
    {...proof,source:{...source,exit:0}},
    {...proof,source:{...source,terminalRecorded:true}},
    {...proof,expiresAtMs:proof.expiresAtMs-1},
    null,
  ]) {
    samples.set('5',proof)
    assert(refresh())
    assert.equal(worker('5'),'Worker running')
    samples.set('5',invalid)
    assert(refresh())
    assert.equal(worker('5'),undefined)
    assert.equal(state('5'),'Paused')
    assert.equal(agent('5'),'—')
    assert.equal(summary(),'0 running · 1 paused')
    assert.match(row('5').getAttribute('aria-label')!,/ · Paused · —$/)
  }
  samples.set('5',{...proof,source:{...source,phase:'waiting'}})
  assert(refresh())
  assert.equal(worker('5'),'Worker waiting')
})

test('a rejected sample cannot change an accepted row when the reader reuses its objects', async t=>{
  const {row,state,agent,worker,summary,samples,reads,refresh,runs} = await display(t,[
    {model:'Atlas',phase:'running'},{model:'Nova',phase:'waiting'},
  ])
  const second = samples.get('11')!
  second.stamp = {...second.stamp,grantRevision:'retired'}
  second.source.progress = {...second.source.progress!,percent:99}
  const shared = structuredClone(samples.get('5')!)
  runs!.read = ({ticket}) => {
    reads.push(ticket)
    const { stamp,key,source,...rest } = samples.get(ticket)!
    Object.assign(shared.stamp,stamp)
    Object.assign(shared.key,key)
    Object.assign(shared.source.progress!,source.progress)
    Object.assign(shared.source,{...source,progress:shared.source.progress})
    return Object.assign(shared,rest)
  }
  for (let paint = 0; paint < 2; paint++) {
    reads.length = 0
    assert(refresh())
    assert.deepEqual(reads,['5','11'])
    assert.equal(state('5'),'Paused')
    assert.equal(worker('5'),'Worker running')
    assert.equal(agent('5'),'Atlas')
    assert.equal(row('5').querySelector('.bd-bar')!.getAttribute('aria-valuenow'),'42')
    assert.match(row('5').querySelector('.lr-pg')!.title,/ · 4s since start$/)
    assert.equal(worker('11'),undefined)
    assert.equal(agent('11'),'—')
    assert.equal(summary(),'0 running · 2 paused')
  }
})

test('a reader cannot change the assignment it is checked against', async t=>{
  const {state,agent,worker,samples,refresh,runs} = await display(t,[{model:'Atlas',phase:'running'}])
  const pin = {...samples.get('5')!.key}
  runs!.pin = () => pin
  assert(refresh())
  assert.equal(worker('5'),'Worker running')
  const proof = samples.get('5')!
  const later = {...proof,key:{...proof.key,attempt:'later'}}
  for (const target of ['pin','argument']) {
    runs!.read = key => {
      Object.assign(target === 'pin' ? pin : key,{attempt:'later'})
      return later
    }
    assert(refresh())
    assert.equal(state('5'),'Paused')
    assert.equal(worker('5'),undefined,target)
    assert.equal(agent('5'),'—')
    pin.attempt = proof.key.attempt
  }
})

for (const change of ['pin','pin argument','read','read grant']) {
  test(`a ticket reused during ${change} cannot redirect the read or inherit its evidence`, async t=>{
    const h = await display(t,[{model:'Atlas'}])
    const identity = h.live[0].identity, proof = h.samples.get('5')!
    const asked: string[] = []
    h.runs!.pin = key => {
      if (change === 'pin') identity.generation = 'later'
      if (change.startsWith('pin')) Object.assign(key,{generation:'later'})
      return { ...proof.key,generation:key.generation }
    }
    h.runs!.read = key => {
      asked.push(key.generation)
      if (change === 'read') identity.generation = 'later'
      if (change === 'read grant') identity.grant = 'other'
      return proof
    }
    assert(h.refresh())
    assert.deepEqual(asked,change.startsWith('pin') ? [] : [proof.key.generation])
    assert.equal(h.agent('5'),'—')
    assert.equal(h.row('5').querySelector('.bd-bar'),null)
    assert.equal(h.state('5'),'Paused')
  })
}
