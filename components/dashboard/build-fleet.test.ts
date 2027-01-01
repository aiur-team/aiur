// A whole project becomes visible while the Fleet reports of a viewer are read. Its board must say that one gateway is missing, and never that it is empty.
// Real: readFleet, readFleetContacts, buildFleet and mountBuild over the sample board.
// Simulated: the page, the grants, the saved reports and the clock. The Rust policy is a fixed reply for each exact input, so `empty` is what that reply says.
import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { readFleet, readFleetContacts, type FleetHost, type FleetReport, type FleetSource, type FleetTable, type FleetView } from '../fleet-view/client/read.ts'
import { snapshot } from './examples/build/owner.mts'
import { buildFleet, type FleetSample } from './src/build-fleet.ts'
import { mountBuild, type BuildHost } from './src/build.ts'
import { simulatedDOM } from './test/simulated-dom.ts'

const A: FleetSource = { project:'A', gateway:'Studio' }, B: FleetSource = { project:'B', gateway:'Laptop' }
const staleMs = 60_000, request = { projects:['A','B'], staleMs }, never = new AbortController().signal
const frame = await snapshot({ planningInput, projectPlanning }), { assigned, now } = frame
const fact = { connected:true, observedMs:now-4 }
const worker = { attempt:assigned.attempt, gateway:B.gateway, role:'Designer', observedMs:fact.observedMs, stopAckMs:null }
/** `ahead` adds a claim dated after the snapshot. The policy calls that partial, and the contact of the gateway does not show it. */
const item = (stopAckMs: number | null, ahead: boolean) => ({ work:'work-5', activity:{ kind:'running' as const }, deadlineMs:null,
  claim:ahead ? { generation:'7', owner:'peer', observedMs:now+1 } : null, child:{ ...worker, stopAckMs } })
const report = (items: FleetReport['items'] = []): FleetReport =>
  ({ ...fact, complete:true, items, capacity:null, requested:null, applied:null, usage:null })

/** The declared policy replies: which sources and which reports of them were given, and the table for exactly that. */
function policy({ stopAckMs, unclear, ahead, complete }: { stopAckMs: number | null, unclear: boolean, ahead: boolean, complete: boolean }): [FleetSource[], FleetSource[], FleetTable][] {
  const seen = { ...fact, gateway:B.gateway, ageMs:4, fresh:true }, { child, claim, ...rest } = item(stopAckMs,ahead)
  const claims = claim ? [{ generation:claim.generation, owner:claim.owner, sources:[{ ...seen, observedMs:claim.observedMs, ageMs:null, fresh:false }] }] : []
  const row = { ...rest, project:'B', source:seen, sources:[seen], children:[child], conflictingChildren:[], claims }, own = ahead || !complete
  return [
    [[A], [A], { rows:[], empty:['A'], missing:[], partial:false, capacity:[] }],
    [[A], [], { rows:[], empty:[], missing:[A], partial:true, capacity:[] }],
    [[B], [B], { rows:[row], empty:[], missing:[], partial:own, capacity:[] }],
    [[B], [], { rows:[], empty:[], missing:[B], partial:true, capacity:[] }],
    [[A,B], [A], { rows:[], empty:['A'], missing:[B], partial:true, capacity:[] }],
    [[A,B], [B], { rows:[row], empty:[], missing:[A], partial:true, capacity:[] }],
    [[A,B], [A,B], { rows:[row], empty:['A'], missing:[], partial:own || unclear, capacity:[] }],
  ]
}

/** One viewer. `during` runs while a saved report is read. `unclear` is a policy that calls only both projects together partial. `lost` has no saved report. */
function viewer() {
  const at = { grants:[A], stopAckMs:null as number | null, unclear:false, ahead:false, complete:true, lost:[] as string[],
    during:undefined as (() => void) | undefined, asked:[] as string[], calls:[] as string[] }
  const host: FleetHost = {
    permitted: who => who === 'operator' ? at.grants : [], now: () => now,
    async saved({ project }) {
      at.asked.push(project)
      at.during?.()
      if (at.lost.includes(project)) return null
      return project === 'B' ? { ...report([item(at.stopAckMs,at.ahead)]), complete:at.complete } : report()
    },
    binding: { fleet(scope, pages) {
      at.calls.push(scope.map(source => source.project).join('+'))
      const known = policy(at).find(([sources,read]) =>
        JSON.stringify([sources,read]) === JSON.stringify([scope,pages.map(page => page.source)]))
      assert(known, 'no declared reply for this input')
      return known[2]
    } },
  }
  return { at, host }
}

/** What the project worker hands to one board: its own sources, gaps, rows and current assignments, and nothing of another project. */
function sample(view: FleetView, project: string, stamp: FleetSample['stamp']): FleetSample | 'denied' {
  if (view.refused.includes(project)) return 'denied'
  const mine = <T extends { project: string }>(rows: readonly T[]) => rows.filter(row => row.project === project)
  return {
    stamp, expiresAtMs:stamp.expiresAtMs, asOfMs:view.asOfMs, staleMs, missing: mine(view.missing),
    // The one flag of the view would warn on every board. Only the word complete clears the warning, so a missing entry warns too.
    partial: view.coverage?.find(entry => entry.project === project)?.state !== 'complete',
    sources: mine(view.sources), rows: mine(view.rows),
    assignments: project === 'B' ? [{ ...assigned, work:'work-5', gateway:B.gateway }] : [],
  }
}

type Read = (signal: AbortSignal) => ReturnType<typeof readFleet>
/** Mount the board of one project with both Fleet slots. Each paint reads once. */
async function board(t: TestContext, project: string, read: Read) {
  const root = simulatedDOM(t), stamp = { ...frame.stamp, project }
  const reads: Awaited<ReturnType<Read>>[] = []
  const panels = buildFleet(async (_,signal) => {
    const answer = await read(signal)
    reads.push(answer)
    return typeof answer === 'string' ? answer : sample(answer,project,stamp)
  })
  const host: BuildHost = {
    path:'/build', binding:{ ...frame.binding, project }, signal:never, now:() => now, current:() => stamp, view:'Kanban', panels,
    read: filter => {
      const found = frame.answers.find(({ result }) => result.kind === 'ready' && JSON.stringify(result.state.scope) === JSON.stringify(filter))
      return found ? { ...found, stamp } : null
    },
  }
  const build = mountBuild(root as unknown as HTMLElement,host)
  assert(build !== 'invalidRoute')
  t.after(build.dispose)
  const texts = (name: string) => root.querySelectorAll(name).flatMap(found => found.all()).map(found => found.textContent).filter(Boolean)
  async function show(): Promise<Shown> {
    // Every answer here is ready at once, so one turn of the event loop paints it.
    await new Promise(setImmediate)
    return {
      status: texts('.bd-gateways').join(' '),
      workers: root.querySelectorAll('.bd-operator').map(found => found.textContent),
      note: texts('.bd-fleet').filter(text => /unavailable|No visible/.test(text)),
    }
  }
  await show()
  return { reads, show, refresh: () => assert(build.refresh()) }
}
type Shown = { status: string, workers: string[], note: string[] }
const unknown = ['Agent states unavailable']
// The first board and a board without a worker say the same in the worker slot. So only the gateway slot tells a gap from a known gateway.
const gap: Shown = { status:'1 gateway · 1 unavailable', workers:[], note:unknown }
const idle: Shown = { status:'1 gateway', workers:[], note:unknown }
const busy: Shown = { status:'1 gateway', workers:['Designer · Laptop'], note:[] }
const warned = '1 gateway · partial report'
const refused: Shown = { status:'Gateway status unavailable', workers:[], note:unknown }

test('a project that appears during the read is missing, then shows its one worker, and loses it after a stop or a withdrawal',async t => {
  const { at, host } = viewer(), fleet: Read = signal => readFleet(request,'operator',host,signal)
  const boards = [await board(t,'A',fleet), await board(t,'B',fleet)]
  const steps: { name: string, before: FleetSource[], after: FleetSource[], stopAckMs?: number, asked: string[], empty: string[],
    missing: FleetSource[], refused: string[], partial: boolean, states?: string, lost?: string[], ahead?: boolean, unclear?: boolean, incomplete?: boolean, shown: Shown, other?: Shown }[] = [
    { name:'joins during the read', before:[A], after:[A,B], asked:['A'], empty:['A'], missing:[B], refused:[], partial:true, states:'A complete, B partial', shown:gap },
    { name:'read again', before:[A,B], after:[A,B], asked:['A','B'], empty:['A'], missing:[], refused:[], partial:false, shown:busy },
    { name:'withdrawn during the read', before:[A,B], after:[A], asked:['A','B'], empty:['A'], missing:[], refused:['B'], partial:true, shown:refused },
    { name:'not visible', before:[A], after:[A], asked:['A'], empty:['A'], missing:[], refused:['B'], partial:true, shown:refused },
    { name:'visible again', before:[A,B], after:[A,B], asked:['A','B'], empty:['A'], missing:[], refused:[], partial:false, shown:busy },
    { name:'only A is missing', before:[A,B], after:[A,B], lost:['A'], asked:['A','B'], empty:[], missing:[A], refused:[], partial:true, states:'A partial, B complete', shown:busy, other:gap },
    { name:'A is missing and B has a claim after the snapshot', before:[A,B], after:[A,B], lost:['A'], ahead:true, asked:['A','B'], empty:[], missing:[A], refused:[], partial:true,
      states:'A partial, B partial', shown:{ ...busy, status:warned }, other:gap },
    { name:'the same after a confirmed stop', before:[A,B], after:[A,B], lost:['A'], ahead:true, stopAckMs:now-1, asked:['A','B'], empty:[], missing:[A], refused:[], partial:true,
      states:'A partial, B partial', shown:{ ...idle, status:warned }, other:gap },
    { name:'A is missing and B is incomplete', before:[A,B], after:[A,B], lost:['A'], incomplete:true, asked:['A','B'], empty:[], missing:[A], refused:[], partial:true,
      states:'A partial, B partial', shown:{ ...busy, status:warned }, other:gap },
    { name:'A reconnects', before:[A,B], after:[A,B], ahead:true, asked:['A','B'], empty:['A'], missing:[], refused:[], partial:true, states:'A complete, B partial', shown:{ ...busy, status:warned } },
    { name:'both are current', before:[A,B], after:[A,B], asked:['A','B'], empty:['A'], missing:[], refused:[], partial:false, shown:busy },
    { name:'B alone with its partial report', before:[B], after:[B], ahead:true, asked:['B'], empty:[], missing:[], refused:['A'], partial:true, states:'B partial', shown:{ ...busy, status:warned }, other:refused },
    { name:'B alone', before:[B], after:[B], asked:['B'], empty:[], missing:[], refused:['A'], partial:true, shown:busy, other:refused },
    { name:'partial, and no project explains it', before:[A,B], after:[A,B], asked:['A','B'], empty:['A'], missing:[], refused:[], partial:true, unclear:true, states:'A unknown, B unknown',
      shown:{ ...busy, status:warned }, other:{ ...idle, status:warned } },
    { name:'incomplete report', before:[A,B], after:[A,B], asked:['A','B'], empty:['A'], missing:[], refused:[], partial:true, incomplete:true, states:'A complete, B partial',
      shown:{ ...busy, status:warned } },
    { name:'confirmed stop', before:[A,B], after:[A,B], stopAckMs:now-1, asked:['A','B'], empty:['A'], missing:[], refused:[], partial:false, shown:idle },
  ]
  for (const step of steps) {
    at.stopAckMs = step.stopAckMs ?? null
    at.unclear = !!step.unclear
    at.ahead = !!step.ahead
    at.lost = step.lost ?? []
    at.complete = !step.incomplete
    at.during = () => { at.grants = step.after }
    for (const [index,each] of boards.entries()) {
      const label = step.name + ', board ' + 'AB'[index]
      at.grants = step.before
      at.asked.length = at.calls.length = each.reads.length = 0
      each.refresh()
      const shown = await each.show()
      // Both slots were painted from one read, and it asked each permitted source once.
      assert.deepEqual([each.reads.length,at.asked],[1,step.asked],label)
      const [view] = each.reads
      assert(typeof view === 'object',label)
      const { empty, missing, refused, partial } = view
      assert.deepEqual({ empty, missing, refused, partial },
        { empty:step.empty, missing:step.missing, refused:step.refused, partial:step.partial },label)
      const visible = step.after.map(({ project }) => project)
      assert.equal(view.coverage?.map(({ project, state }) => project + ' ' + state).join(', '),step.states ?? visible.map(project => project + ' complete').join(', '),label)
      // Painting asks no policy. Only a partial read of both projects asks it once more for each of them.
      assert.deepEqual(at.calls,visible.length > 1 && step.partial ? ['A+B','A','B'] : [visible.join('+')],label)
      // The gap and the worker of B never reach the board of A.
      assert.deepEqual(shown,index ? step.shown : step.other ?? idle,label)
      // A source that was never read has no contact. The reader without the policy says the same.
      const unread = view.contacts!.filter(({ state }) => state === 'missing').map(({ project, gateway }) => ({ project, gateway }))
      assert.deepEqual(unread,step.missing,label)
      at.grants = step.before
      const contacts = await readFleetContacts(request,'operator',host,never)
      assert(typeof contacts === 'object',label)
      assert.deepEqual([contacts.contacts,contacts.refused],[view.contacts,view.refused],label)
    }
  }
})

test('control: the first list of sources alone never shows the gap',async t => {
  const { at, host } = viewer()
  at.during = () => { at.grants = [A,B] }
  // The grant is not read again after the reports. B looks refused, although it is visible now.
  const first = [A], old = { ...host, permitted:() => first }
  assert.deepEqual(await (await board(t,'B',signal => readFleet(request,'operator',old,signal))).show(),refused)
  // A faulty host names the sources of now with that first result, and drops its refusal and its partial flag. B has no coverage entry, so its board still warns.
  // B looks like a gateway without a problem only when the host also claims complete coverage.
  const mixed = (more: Partial<FleetView>) => board(t,'B',async signal => {
    const view = await readFleet(request,'operator',old,signal)
    assert(typeof view === 'object')
    return { ...view, refused:[], partial:false, sources:at.grants.map(source => ({ ...source, requested:null, applied:null, usage:null })), ...more }
  })
  for (const more of [{}, { coverage:undefined }]) assert.deepEqual(await (await mixed(more)).show(),{ ...idle, status:warned })
  assert.deepEqual(await (await mixed({ coverage:[{ project:'B', state:'complete' }] })).show(),idle)
})

test('without the policy both slots are unavailable, and nothing is read or counted as zero',async t => {
  const { at, host } = viewer()
  at.grants = [A,B]
  const each = await board(t,'B',signal => readFleet(request,'operator',{ ...host, binding:null },signal))
  assert.deepEqual([await each.show(),each.reads,at.asked],[refused,['unavailable'],[]])
})
