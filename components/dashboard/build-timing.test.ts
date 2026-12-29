import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { snapshot } from './examples/build/owner.mts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { buildGantt } from './src/build-gantt.ts'
import { mountBuild, type BuildHost } from './src/build.ts'

type Read = NonNullable<BuildHost['times']>
type Value = NonNullable<ReturnType<Read>>
const hour = 3_600_000

async function display(t: TestContext, values: Record<string,Partial<Value>>, view: 'Kanban' | 'Gantt' = 'Kanban',
  provide?: (reads: { times?: Read }, read: Read, life: AbortController) => void,
  adjust?: (stamps: Partial<Value['stamp']>[]) => void) {
  const root = simulatedDOM(t), frame = await snapshot({ planningInput, projectPlanning })
  adjust?.([frame.binding,frame.stamp,frame.answers[0]!.stamp])
  const life = new AbortController(), asked: string[] = []
  let bend = (value: Value): Value | null => value
  const times: Read = key => {
    asked.push(key.id)
    return values[key.id] ? bend({ stamp:{ ...frame.stamp }, ticket:key.id, generation:key.generation,
      expiresAtMs:frame.stamp.expiresAtMs, ...values[key.id] }) : null
  }
  const host: BuildHost = {
    path:'/build', binding:frame.binding, signal:life.signal, view,
    now:()=>frame.now, current:()=>frame.stamp, read:()=>frame.answers[0],
  }
  // Each view gets its own reader object, so a reader on the wrong one shows up.
  const reads: { times?: Read } = view === 'Kanban' ? host : {}
  if (provide) provide(reads,times,life)
  else reads.times = times
  if (view === 'Gantt') host.views = { Gantt:buildGantt(reads) }
  const mounted = mountBuild(root as unknown as HTMLElement,host)
  if (mounted === 'invalidRoute') assert.fail('Invalid mount')
  t.after(mounted.dispose)
  const card = (id: string) => root.querySelectorAll('.bd-card').find(item=>item.dataset.id === id)!
  const part = (id: string, name: string) => card(id).querySelector(name)
  return { root, frame, host, life, asked, mounted, card, part,
    words:(id: string) => card(id).all().map(item=>item.textContent).join(' '),
    label:(id: string) => part(id,'.bd-in')!.title,
    bend(next: typeof bend) { bend = next; return mounted.refresh() } }
}

// Work 3 is held at Q1. Work 2 is at Q2 and has a dependency outside the view. Work 4 is unranked. 1 is backlog, 5 runs, 6 is done.
const known = {
  2:{ complexity:5, points:8, estimateMs:3*hour }, 3:{ complexity:3, points:0, estimateMs:1.5*hour, overridden:true },
  1:{ complexity:1, points:2.5 }, 5:{ complexity:4, points:3 }, 6:{ complexity:2, points:1 },
}

test('Kanban shows known complexity, points and estimates next to the queue status', async t => {
  const h = await display(t,known)
  for (const column of ['nq','hist']) h.root.all().find(item=>item.dataset.kcol === column)!.dispatchEvent(new Event('click'))
  const digits = ['1','2','3','5','6'].map(id=>h.part(id,'.bd-cx')!.all().map(item=>item.textContent).join(''))
  assert.deepEqual(digits,['1','5','3','4','2'])
  assert.equal(h.part('5','.bd-cx')!.getAttribute('aria-hidden'),'true')
  assert.match(h.part('5','.bd-cx')!.title,/Complexity 4 of 5 · 3 points/)
  // The status keeps its own detail, so the values need another line here.
  assert.equal(h.part('2','.bd-status')!.children[1].textContent,'Outside this view')
  assert.equal(h.part('2','.kb-values')!.textContent,'≈3h · 8\u00a0pts')
  assert.equal(h.part('3','.kb-values'),null)
  assert.equal(h.part('3','.bd-status')!.children[1].textContent,'≈1.5h · 0\u00a0pts')
  assert.equal(h.part('1','.bd-status')!.children[1].textContent,'2.5\u00a0pts')
  assert.match(h.label('2'),/Q2 · Blocked · Outside this view.*Complexity 5 of 5 · 8 points · Estimate 3 hours/)
  assert.match(h.label('5'),/Complexity 4 of 5 · 3 points/)
  assert.doesNotMatch(h.words('5'),/pts/)
  assert.match(h.label('6'),/Complexity 2 of 5 · 1 point$/)
})

test('an override shows its cue and no reason', async t => {
  const h = await display(t,{ ...known, 2:{ points:1, overridden:true } })
  h.bend(value=>Object.assign(value,{ reason:'Private reason' }))
  assert.match(h.words('3'),/Estimate overridden/)
  assert.match(h.label('3'),/Estimate 1.5 hours, overridden/)
  assert.doesNotMatch(h.words('2')+h.label('2'),/overridden/,'an override without its estimate')
  assert.doesNotMatch(h.root.all().map(item=>item.textContent+item.title).join(),/Private reason/)
})

test('missing and invalid values stay unknown and keep the known ones', async t => {
  const h = await display(t,{ 2:{ points:5 }, 3:{ estimateMs:2*hour } })
  assert.equal(h.part('2','.bd-cx')!.textContent,'—')
  assert.equal(h.part('2','.kb-values')!.textContent,'5\u00a0pts')
  assert.equal(h.part('3','.bd-status')!.children[1].textContent,'≈2h')
  assert.match(h.label('2'),/Complexity unknown · 5 points · Estimate unknown/)
  assert.match(h.label('4'),/Complexity unknown · Points unknown · Estimate unknown/)
  assert.doesNotMatch(h.words('4'),/pts|≈/)
  const bad: Record<string,unknown>[] = [
    ...[0,6,2.5,-1,NaN,'3'].map(complexity=>({ complexity })),
    ...[-1,NaN,Infinity,'5',null].map(points=>({ points })),
    ...[0,-1,NaN,1.5,'9'].map(estimateMs=>({ estimateMs })),
  ]
  for (const value of bad) {
    const h = await display(t,{ 3:value as Partial<Value> }), at = JSON.stringify(value)+String(Object.values(value)[0])
    assert.match(h.label('3'),/Complexity unknown · Points unknown · Estimate unknown/,at)
    assert.equal(h.part('3','.bd-cx')!.textContent,'—',at)
    assert.doesNotMatch(h.words('3'),/pts|≈/,at)
  }
})

test('a very short estimate is not rounded up', async t => {
  for (const [estimateMs,text,name] of [
    [1,'<0.01h','less than 0.01 hours'], [17_999,'<0.01h','less than 0.01 hours'], [18_000,'<0.01h','less than 0.01 hours'],
    [35_999,'<0.01h','less than 0.01 hours'], [36_000,'≈0.01h','0.01 hours'], [hour,'≈1h','1 hour'],
  ] as const) {
    const h = await display(t,{ 2:{ estimateMs } })
    assert.equal(h.part('2','.kb-values')!.textContent,text,String(estimateMs))
    assert(h.label('2').endsWith('Estimate '+name),h.label('2'))
  }
})

test('a board without a provider stays as it was', async t => {
  const h = await display(t,known)
  delete h.host.times
  h.asked.length = 0
  assert(h.mounted.refresh())
  assert.equal(h.root.querySelector('.bd-cx'),null)
  assert.doesNotMatch(h.label('2'),/Complexity|oints|Estimate/)
  assert.deepEqual(h.asked,[])
})

test('compact cards keep the values in their name only', async t => {
  const h = await display(t,known)
  h.root.all().find(item=>item.dataset.ksize === 'line')!.dispatchEvent(new Event('click'))
  assert.equal(h.root.querySelector('.bd-cx'),null)
  assert.doesNotMatch(h.words('2'),/pts|≈/)
  assert.match(h.label('2'),/Complexity 5 of 5 · 8 points · Estimate 3 hours/)
})

test('a value for other access, another ticket or an older plan stays unknown in Kanban and Gantt', async t => {
  const stale: [string,(value: Value) => Value | null][] = [
    ...(['actor','account','project','repository','grantRevision','executor','epoch','grant','queueRevision',
      'orderRevision','activityRevision'] as const).map(key=>
      [key,(value: Value)=>({ ...value,stamp:{ ...value.stamp,[key]:'other' } })] as [string,(value: Value) => Value]),
    ['stamp generation',value=>({ ...value,stamp:{ ...value.stamp,generation:value.stamp.generation-1 } })],
    ['ticket generation',value=>({ ...value,generation:'older' })],
    ['ticket',value=>({ ...value,ticket:'99' })],
    ['expiry',value=>({ ...value,expiresAtMs:value.expiresAtMs-1 })],
    ['no expiry',value=>({ ...value,expiresAtMs:NaN })],
    ['missing',()=>null],
    ['failed',()=>{ throw Error('Offline') }],
  ]
  for (const view of ['Kanban','Gantt'] as const) {
    const h = await display(t,known,view)
    const shown = () => /Estimate 3 hours|≈ 3h 0m/.test(h.label('2'))
    assert(shown(),view)
    for (const [name,change] of stale) {
      // Only ticket 2 gets a bad value. The next card keeps its good one.
      assert(h.bend(value=>value.ticket === '2' ? change(value) : value),name)
      assert(!shown(),view+' · '+name)
      assert.match(h.label('2'),/Estimate unknown/,view+' · '+name)
      assert.match(h.label('3'),/Estimate 1.5 hours|≈ 1h 30m/,view+' · '+name)
    }
    assert(h.bend(value=>value))
    assert(shown(),view+' recovers')
  }
})

test('a host that reuses its reading cannot change a value after the check', async t => {
  for (const view of ['Kanban','Gantt'] as const) {
    const h = await display(t,known,view), { current } = h.host
    let held: Value | undefined, swaps = 0
    h.host.current = () => {
      // The check of the stamp runs host code. The host now fills the same object for another ticket.
      if (held) { Object.assign(held,{ estimateMs:99*hour, complexity:1, points:99 }); held = undefined; swaps++ }
      return current()
    }
    assert(h.bend(value=>{ held = value; return value }))
    assert(swaps>0,view)
    assert.match(h.label('2'),/Estimate 3 hours|≈ 3h 0m/,view)
    assert.doesNotMatch(h.root.all().map(item=>item.title).join(),/99/,view)
  }
})

test('access that ends during a reading leaves no value', async t => {
  for (const view of ['Kanban','Gantt'] as const) for (const lose of ['abort','revoke'] as const) {
    const h = await display(t,known,view)
    h.asked.length = 0
    assert.equal(h.bend(value=>{
      if (lose === 'abort') h.life.abort()
      else h.host.current = () => null
      return value
    }),false)
    assert.equal(h.asked.length,1,'the host is not asked again without access')
    assert.doesNotMatch(h.root.all().map(item=>item.textContent+item.title).join(),/pts|≈|Estimate|points/,view+lose)
  }
})

test('a provider can be a method that uses its own object', async t => {
  for (const view of ['Kanban','Gantt'] as const) {
    const h = await display(t,known,view,(reads,read)=>Object.assign(reads,{
      factor:2, times(this: { factor: number }, key: Parameters<Read>[0]) {
        const value = read(key)
        return value && { ...value,estimateMs:this.factor*hour }
      },
    }))
    assert.match(h.label('2'),/Estimate 2 hours|≈ 2h 0m/,view)
  }
})

test('a provider lookup that fails keeps every card, and one that ends access shows nothing', async t => {
  for (const view of ['Kanban','Gantt'] as const) {
    let looks = 0
    const h = await display(t,known,view,reads=>Object.defineProperty(reads,'times',{ get() { looks++; throw Error('Offline') } }))
    assert(looks>0,view)
    for (const id of ['2','3','4','5']) assert(h.card(id),view+' '+id)
    assert.match(h.label('2'),/Q2 · Blocked · Outside this view.*Estimate unknown/,view)

    looks = 0
    let end = false
    const lost = await display(t,known,view,(reads,read,life)=>Object.defineProperty(reads,'times',{ get() {
      looks++
      if (end) life.abort()
      return read
    } }))
    assert.match(lost.label('2'),/Estimate 3 hours|≈ 3h 0m/,view)
    end = true
    looks = lost.asked.length = 0
    assert.equal(lost.mounted.refresh(),false)
    assert.deepEqual([looks,lost.asked.length],[1,0],view+' stops at the lookup')
    assert.equal(lost.root.querySelector('.bd-card'),null,view)
    lost.mounted.refresh()
    assert.equal(looks,1,view+' looks again without access')
  }
})

test('only Kanban looks at the provider of the board', async t => {
  let looks = 0
  const h = await display(t,known,'Gantt')
  Object.defineProperty(h.host,'times',{ get() { looks++; return undefined } })
  assert(h.mounted.refresh())
  assert(h.card('2'))
  assert.equal(looks,0)
})

test('a read-only card with values is a named group without an action', async t => {
  const h = await display(t,known), press = (size: string) =>
    h.root.all().find(item=>item.dataset.ksize === size)!.dispatchEvent(new Event('click'))
  const facts = () => [...['role','aria-label'].map(name=>h.card('2').getAttribute(name)),Reflect.get(h.card('2'),'tabIndex')]
  for (const size of ['full','line']) {
    press(size)
    assert.deepEqual(facts(),['group',h.label('2'),undefined],size)
    assert.match(h.label('2'),/Complexity 5 of 5 · 8 points · Estimate 3 hours/)
  }
  h.host.ticket = () => {}
  assert(h.mounted.refresh())
  assert.deepEqual(facts(),['button',h.label('2'),0])
  delete h.host.ticket
  delete h.host.times
  assert(h.mounted.refresh())
  assert.deepEqual(facts(),[null,null,undefined],'no provider, no change')
})

test('a stamp keeps its scope when the fields are inherited or hidden', async t => {
  for (const view of ['Kanban','Gantt'] as const) {
    // The current stamp leaves out the optional fields. An answer for another instance or plan must not match it.
    const h = await display(t,known,view,undefined,stamps=>stamps.forEach(stamp=>{ delete stamp.instance; delete stamp.activityRevision }))
    const bare = h.frame.stamp, shown = () => /Estimate 3 hours|≈ 3h 0m/.test(h.label('2'))
    const forms: [string,(extra: object) => object][] = [
      ['own',extra=>({ ...bare,...extra })],
      ['inherited',extra=>Object.assign(Object.create(extra),bare)],
      ['hidden',extra=>Object.defineProperties({ ...bare },Object.fromEntries(Object.entries(extra).map(([key,value])=>[key,{ value }])))],
    ]
    for (const [name,form] of forms) {
      h.bend(value=>({ ...value,stamp:form({}) as Value['stamp'] }))
      assert(shown(),view+' '+name+' matches')
      for (const extra of [{ instance:'other' },{ activityRevision:'other' }]) {
        h.bend(value=>({ ...value,stamp:form(extra) as Value['stamp'] }))
        assert(h.card('2') && !shown(),view+' '+name+' '+Object.keys(extra))
      }
    }
  }
})
