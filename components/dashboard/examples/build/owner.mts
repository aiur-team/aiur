import { snapshot as runSnapshot } from '../../../run-snapshots/src/snapshot.ts'
import type { PlanningRead } from '../../../build-activity-board/src/planning.ts'
import { fixture } from '../../../build-activity-board/fixtures/planning.ts'
import assert from 'node:assert/strict'

const variants = [{}, { lane: 'docs' }, { lane: 'general' }, { feature: '1' }, { queueHeld: true },
  { paused: true }, { stalled: true }, { blocked: true }, { lane: 'docs', queueHeld: true }]
type Filter = NonNullable<NonNullable<PlanningRead['control']>['state']>['scope']
type FrameOptions = {
  configure?(read: Awaited<ReturnType<typeof fixture>>): void
  scopes?: Filter[]
  run?: typeof runSnapshot
}

export async function snapshot({projectPlanning,planningInput}: typeof import('../../../build-activity-board/src/planning.ts'), second = false, additionalHistory = 0, privateCount = 1, options: FrameOptions = {}) {
  const read = await fixture(second,privateCount,additionalHistory)
  read.maxAgeMs = 30_000
  options.configure?.(read)
  const { repository,grant,executor,epoch,generation,queueRevision,orderRevision } = read.current
  const binding = { actor:'operator',account:'workspace',grantRevision:'a',project:repository,
    instance:'github.test',repository,grant,executor,epoch }
  const stamp = { ...binding,generation,activityRevision:read.current.revision,orderRevision,queueRevision,
    expiresAtMs:read.activity.observedMs+read.maxAgeMs+1 }
  const answers = (options.scopes ?? variants).map(scope=>{
    const control = {repository,grant,executor,epoch,state:{view:'kanban' as const,scope}}
    const result=projectPlanning({...read,control})
    assert.equal(result.kind,'ready')
    return {stamp,result}
  })
  const details = read.current.members.map((member,index)=>{
    const ticket=read.tracker.data[index]
    assert.equal(member.ref,ticket.ref)
    const key = { project:binding.project,repository,ticket:member.id,generation:ticket.generation }
    const lifecycle = {status:'read',key,observedMs:read.tracker.observedMs,value:{state:ticket.lifecycle,revision:ticket.revision}}
    return {status:'read',key,revision:generation,history:{},sources:{lifecycle}}
  })
  const scope = { project:repository, run:'sample-run', attempt:'A' }
  const stream = { scope, source:'local',epoch }
  const observedMs = read.activity.observedMs
  const startedAtMs = observedMs - 4_000
  const through = second ? 4 : 3
  const events = [
    { ...stream, seq:1, position:1, revision:1, occurredMs:startedAtMs, kind:'start' },
    { ...stream, seq:2, position:2, revision:1, occurredMs:observedMs-1, kind:'wait',reason:'paused' },
    { ...stream, seq:3, position:3, revision:1, occurredMs:observedMs, kind:'progress',percent:42,step:'Build' },
  ]
  if (second) events.push({ ...stream, seq:4, position:4, revision:1, occurredMs:observedMs, kind:'progress',percent:68,step:'Build' })
  const result = (options.run ?? runSnapshot)({ ...scope, through, events, asOfMs:read.asOfMs, maxAgeMs:read.maxAgeMs,
    ends:[{ ...stream, position:through, throughSeq:through }], terminal:null })
  assert(typeof result !== 'string')
  const { position,coverage,freshness,phase,terminalRecorded,exit,progress } = result
  assert.equal(coverage,'complete')
  assert(progress)
  const source = { position,coverage,freshness,phase,terminalRecorded,exit,
    progress:{ percent:progress.percent,observedMs:progress.observedMs,freshness:progress.freshness } }
  const member = read.current.members.find(row=>row.id==='5')!
  const assigned = { ticket:member.id,generation:member.generation,run:scope.run,attempt:scope.attempt,through }
  const evidence = { stamp,key:{...assigned},expiresAtMs:stamp.expiresAtMs,startedAtMs,source }
  const view = read.order.data.view
  const order = { ...view,tickets:view.tickets.map(row=>({ ...row,url:'' })),breadcrumbs:[] }
  const plan = { stamp,feature:read.current.feature,order,bindings:read.order.data.bindings }
  const frame = {plan,assigned,evidence,activity:planningInput(read),binding, stamp, answers, details, now: read.asOfMs}
  assert(!/secret-|Not for export|admitted-|repository_url/.test(JSON.stringify(frame)))
  return frame
}
