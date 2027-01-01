import assert from 'node:assert/strict'
import { fixture } from '../../../build-activity-board/fixtures/planning.ts'
import { projectPlanning } from '../../../build-activity-board/src/planning.ts'
import type { QueueReceipt, QueueWriter } from '../../../group-queue/src/commit.ts'
import { priorityQueue } from '../../src/build-priority-owner.ts'
import type { BuildStamp } from '../../src/build.ts'

/** @internal Local authenticated caller, storage and evidence. Queue edits and planning projections use the real owners. */
export async function priorityFixture(connect = priorityQueue, project = projectPlanning, grouped = false) {
  const input = await fixture(false,1,grouped ? 5 : 0)
  input.maxAgeMs = 30_000
  const { current, queue, activity, tracker, order } = input
  const { repository, grant, executor, epoch, orderRevision, members } = current
  const binding = { actor:'operator', account:'workspace', grantRevision:'a', project:repository,
    instance:'github.test', repository, grant, executor, epoch }
  const access = { read:true, edit:true, writer:true, now:input.asOfMs, loseReply:false, attempts:0,
    revokeDuringSave:false, conflict:false, regroup:false, reopen:false }
  const receipts = new Map<string,QueueReceipt>()
  const source = queue.data
  const extra = members.find(member=>member.id==='4')!
  source.bindings.push({ work:extra.work, ref:extra.ref, generation:extra.generation })
  source.head = { ...source.head, order:[...source.head.order,extra.work],
    weeklyBps:{ team:{ [repository]:4000 } } }
  if (grouped) {
    const ids = ['3','2','4','5','6','7','1','101','102','103','104','105']
    const byWork: Record<string,string> = {}
    source.bindings = ids.map((id,i) => {
      const {work,ref,generation} = members.find(member=>member.id===id)!
      byWork[work] = i < 2 ? 'g1' : i < 7 ? 'g2' : 'g3'
      return {work,ref,generation}
    })
    const groups = { revision:'sets-1', names:{g1:'Design',g2:'Editor',g3:'Tools'}, byWork }
    source.head = { ...source.head, order:source.bindings.map(item=>item.work), groups }
  }
  const projects = Object.fromEntries(members.map(member=>[member.work,repository]))
  const accounts = [{ alias:'team', provider:'local', accountRef:'scope-only' }]
  const expiresAtMs = activity.observedMs + input.maxAgeMs + 1
  function stamp(): BuildStamp {
    return { ...binding, epoch, executor, orderRevision, queueRevision:current.queueRevision,
      generation:current.generation, activityRevision:current.revision, expiresAtMs }
  }
  function publish() {
    current.queueRevision = source.head.revision
    current.generation++
    for (const page of [queue,activity,tracker,order]) page.generation = current.generation
  }
  const allowed = (name: string) => name === current.queue && access.read
  const store = { allowed, read: () => ({ ...source.head, projects, accounts }) }
  const writer: QueueWriter = {
    transact(name, decide) {
      access.attempts++
      assert.equal(name,current.queue)
      if (access.conflict) source.head = { ...source.head,revision:'concurrent',order:[...source.head.order].reverse() }
      if (access.regroup && source.head.groups) source.head = { ...source.head, revision:'changed',
        groups:{ ...source.head.groups,revision:'sets-2' } }
      const result = decide({
        ...store, actor:binding.actor, nextRevision:'queue-' + (current.generation + 1),
        allowed: q => allowed(q) && access.writer,
        receipt(id) {
          if (access.reopen) members[0].generation = 'reopened'
          if (access.revokeDuringSave) access.edit = false
          return receipts.get(id)
        },
        save(id, head, receipt) {
          source.head = { ...source.head, ...head }
          receipts.set(id,receipt)
        },
      })
      if (typeof result === 'object') publish()
      if (access.loseReply) throw Error('reply lost')
      return result
    },
  }
  const client = connect({
    store, writer, now: () => access.now,
    current: () => !access.read ? null : {
      stamp:stamp(), queue:current.queue, editable:access.edit,
      ...(grouped && { groups:{ revision:'sets-1',
        bindings:source.bindings.map(item=>({ ...item, project:repository })) } }),
      members:members.map(member=>({ ...member,
        ...(grouped && Number(member.id) >= 101 && {completed:Number(member.id) <= 103}),
        ...(member.id==='3' && { kind:'Feature', progress:{ completed:3, total:7 } }),
        ...(member.id==='4' && { progress:{ completed:0, total:4 } }),
      })),
    },
  })
  function frame() {
    const answers = [{},{lane:'docs'}].map(scope => {
      const control = {repository,grant,executor,epoch,state:{view:'kanban' as const,scope}}
      const result = project({ ...input,control })
      assert.equal(result.kind,'ready')
      return { stamp:stamp(),result }
    })
    const result = { binding, stamp:stamp(), now:access.now, answers, priority:client.read() }
    assert.doesNotMatch(JSON.stringify(result),/secret-|admitted-|scope-only|weeklyBps|accountRef|Not for export/)
    return result
  }
  return { frame, stamp, access, source, client, receipts, publish, members, projects }
}
