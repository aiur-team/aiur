import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { projectFrame } from './examples/build/projects.mts'
import { simulatedDOM } from './test/simulated-dom.ts'
import { buildList } from './src/build-list.ts'
import type { BuildView } from './src/build.ts'
import type { RunReads } from './src/build-readings.ts'
import { mountBuildProjects, type BuildProjects, type ProjectBuild, type ProjectChoice } from './src/build-projects.ts'

const viewer = { actor:'operator',account:'workspace' }
type Opening = { choice: Readonly<ProjectChoice>, signal: AbortSignal, reply: PromiseWithResolvers<ProjectBuild | null>, host: ProjectBuild }

// The projects come from the Planning owner. Grants, delays and the browser are simulated.
const frames = new Map(await Promise.all(['studio/a','studio/b'].map(async repository =>
  [repository,await projectFrame({ planningInput,projectPlanning },repository,repository === 'studio/a' ? 'North' : 'South')] as const)))

async function setup(t: TestContext, names = ['A','B'], options: Partial<BuildProjects> = {}) {
  const root = simulatedDOM(t), life = new AbortController()
  const openings: Opening[] = [], views: { project: string, view: BuildView }[] = []
  let epochs = 0
  const choices: ProjectChoice[] = names.map(name => {
    const { binding } = frames.get('studio/'+name.toLowerCase())!
    return { project:binding.project,repository:binding.repository,instance:binding.instance,grant:binding.grant,grantRevision:'a',name:'Project '+name }
  })
  const state = { choices:choices as ProjectChoice[] | null, now:frames.get('studio/a')!.now, expiresAtMs:frames.get('studio/a')!.now+60_000, held:false, viewer }
  const fresh = (choice: Readonly<ProjectChoice>, signal: AbortSignal): ProjectBuild => {
    const frame = frames.get(choice.repository)!, epoch = 'mount-'+ ++epochs
    const { project,repository,instance,grant,grantRevision } = choice
    const binding = { ...frame.binding,project,repository,instance,grant,grantRevision,epoch }, stamp = { ...frame.stamp,...binding }
    return {
      path:'/build',binding,signal,view:'Kanban',now:()=>frame.now,current:()=>stamp,
      read:filter=>{
        const answer = frame.answers.find(({ result })=>result.kind === 'ready' && JSON.stringify(result.state.scope) === JSON.stringify(filter))
        return answer?.result.kind === 'ready' ? { stamp,result:{ ...answer.result,epoch } } : null
      },
      panels:{ status(view) { views.push({ project,view }) } },
    }
  }
  const host: BuildProjects = {
    viewer,signal:life.signal,now:()=>state.now,
    list:()=>state.choices && { ...state.viewer,expiresAtMs:state.expiresAtMs,projects:state.choices },
    open(choice,signal) {
      const reply = Promise.withResolvers<ProjectBuild | null>(), next = fresh(choice,signal)
      openings.push({ choice,signal,reply,host:next })
      if (!state.held) reply.resolve(next)
      return reply.promise
    },
    ...options,
  }
  const mounted = mountBuildProjects(root as unknown as HTMLElement,host)
  if (mounted === 'invalidRoute') assert.fail('Invalid mount')
  t.after(mounted.dispose)
  const part = (css: string) => root.querySelector('.'+css) as (ReturnType<typeof simulatedDOM> & { hidden?: boolean }) | null
  const settled = async () => { for (let i=0;i<8;i++) await Promise.resolve() }
  await settled()
  const options_ = () => root.querySelectorAll('.bp-choice')
  return {
    root,life,host,state,openings,views,choices,view:mounted,settled,fresh,part,
    name:()=>part('bp-name')?.textContent, note:()=>part('bp-note')?.textContent,
    picker:()=>part('bp-menu')?.hidden === false,
    offered:()=>options_().filter(item=>!item.disabled).map(item=>item.textContent),
    boards:()=>root.querySelectorAll('.aiur-build').length,
    text:()=>root.all().map(item=>item.textContent).join('\n'),
    async pick(name: string) {
      const item = options_().find(item=>item.textContent === name)
      assert(item && !item.disabled,name)
      item.dispatchEvent(new Event('click'))
      await settled()
    },
    async show(projects: ProjectChoice[] | null) { state.choices = projects; mounted.refresh(); await settled() },
    toggle() { part('bp-switch')!.dispatchEvent(new Event('click')) },
  }
}

const reports = (h: Awaited<ReturnType<typeof setup>>, message: RegExp) => {
  assert.match(h.note() ?? '',message)
  assert(h.picker())
  assert.equal(h.boards(),0)
}

test('the sole project opens when nothing was requested', async t => {
  const h = await setup(t,['A'])
  assert.equal(h.name(),'Project A')
  assert.equal(h.boards(),1)
  assert.equal(h.picker(),false)
  assert.equal(h.part('bp-switch')!.hidden,true)
  assert.equal(h.views.at(-1)!.project,'studio/a')
})

test('several projects wait for a choice', async t => {
  const h = await setup(t)
  reports(h,/Choose a project/)
  assert.equal(h.openings.length,0)
  assert.deepEqual(h.offered(),['Project A','Project B'])
  await h.pick('Project B')
  assert.equal(h.name(),'Project B')
  assert.equal(h.views.at(-1)!.project,'studio/b')
})

test('a request opens only the project that it names', async t => {
  const named = await setup(t,['A','B'],{ requested:{ project:'studio/b',repository:'studio/b' } })
  assert.equal(named.name(),'Project B')
  // Even a single remaining project is never a substitute.
  for (const names of [['A'],['A','B']]) {
    const h = await setup(t,names,{ requested:{ project:'studio/retired',repository:'studio/retired' } })
    reports(h,/not available/)
    assert.equal(h.openings.length,0)
    assert(!h.text().includes('retired'),'an unknown request is not repeated')
    h.view.refresh()
    await h.settled()
    assert.equal(h.openings.length,0)
  }
})

test('an automatic opening needs the same single match until the last list', async t => {
  const from = await setup(t), [a,b] = from.choices, asked = { project:a.project,repository:a.repository }
  const one = { ...a,instance:'one',name:'One' }, two = { ...a,instance:'two',name:'Two' }
  const cases: [BuildProjects['requested'],ProjectChoice[],ProjectChoice[] | null,string[],RegExp?][] = [
    [asked,[one,two],[one,two],[],/not available/],
    [{ ...asked,instance:'two' },[one,two],[one,two],['two']],
    [asked,[one],[one,two],[],/not available/],
    [asked,[one],[two],[],/not available/],
    [asked,[one],[one,b],['one']],
    [undefined,[one],[one,b],[],/Choose a project to open/],
    [undefined,[one],[b],[],/not available/],
    [undefined,[one],[{ ...one,grantRevision:'b' }],['one']],
    [undefined,[one],[],[],/No projects/],
    [undefined,[one],null,[],/unavailable/],
  ]
  for (const [index,[requested,first,last,opened,message]] of cases.entries()) for (const nested of [false,true]) {
    const next = await setup(t,[],requested && { requested,list:() => null }), at = index + String(nested)
    if (!requested) { reports(next,/No projects/); await next.show(null) } // For a request, an empty list is already the answer.
    reports(next,/Projects unavailable/)
    let reads = 0
    next.host.list = () => {
      const projects = ++reads === 1 ? first : last
      if (nested && reads === 2) next.view.refresh()
      return projects && { ...viewer,expiresAtMs:from.state.expiresAtMs,projects }
    }
    await next.show(null)
    assert.deepEqual(next.openings.map(item => item.choice.instance),opened,at)
    if (message) reports(next,message)
    else assert.deepEqual([next.boards(),next.views.at(-1)!.view.stamp.instance,next.openings[0].choice.grantRevision],[1,opened[0],last![0].grantRevision],at)
    // The operator can still open what the last list offers.
    if (!opened.length && last?.length) { await next.pick(last[0].name); assert.equal(next.name(),last[0].name,at) }
  }
})

test('losing the open project clears it and never opens the last one', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  const old = h.views.at(-1)!.view
  await h.show([h.choices[1]])
  reports(h,/ended/)
  assert.equal(old.current(),false)
  assert(h.openings[0].signal.aborted)
  assert.equal(h.openings.length,1)
  assert(!/Project A|North/.test(h.text()))
  // Its return is not a new choice.
  await h.show(h.choices)
  assert.equal(h.openings.length,1)
  await h.pick('Project B')
  assert.equal(h.name(),'Project B')
})

test('A to B to A uses a new mount and ignores every old view and answer', async t => {
  const h = await setup(t)
  h.state.held = true
  await h.pick('Project A')
  assert.match(h.note()!,/Opening/)
  await h.pick('Project B')
  await h.pick('Project A')
  const [first,second,third] = h.openings
  assert(first.signal.aborted && second.signal.aborted && !third.signal.aborted)
  first.reply.resolve(first.host)
  second.reply.resolve(second.host)
  await h.settled()
  assert.equal(h.boards(),0)
  assert.equal(h.name(),'Project A')
  third.reply.resolve(third.host)
  await h.settled()
  assert.equal(h.boards(),1)
  assert.equal(h.views.length,1)
  assert.equal(h.part('bp-view')!.children.length,1,'late answers leave nothing behind')

  h.state.held = false
  await h.pick('Project B')
  await h.pick('Project A')
  const [a,b,again] = h.views.map(item=>item.view)
  assert.deepEqual([a.current(),b.current(),again.current()],[false,false,true])
  // Both projects have ticket 5. The retired card opens nothing in the new board.
  const row = Object.values(a.board.sections).flat().find(row=>row.id === '5')!
  const drawn = h.views.length
  a.open(row.id,row.identity.generation,a.root)
  a.filter('lane','docs')
  assert.equal(h.views.length,drawn)
  assert.notEqual(a.stamp.epoch,again.stamp.epoch)
})

test('the old view is gone before the next project is asked', async t => {
  const h = await setup(t), { open } = h.host, seen: unknown[] = []
  let left: number | undefined
  h.host.open = (choice,signal) => {
    seen.push([h.boards(),h.text().includes('North 2')])
    // Registered before Build, so it runs before Build can remove its own view.
    signal.addEventListener('abort',()=>{ left ??= h.boards() },{ once:true })
    return open(choice,signal)
  }
  await h.pick('Project A')
  assert(h.text().includes('North 2'))
  await h.pick('Project B')
  assert.deepEqual(seen,[[0,false],[0,false]])
  assert.equal(left,0)
  assert(h.openings[0].signal.aborted)
})

test('access that ends while a project opens shows nothing from it', async t => {
  for (const end of ['removed','rotated','unreadable','expired','other viewer'] as const) {
    const h = await setup(t)
    h.state.held = true
    await h.pick('Project A')
    if (end === 'removed') h.state.choices = [h.choices[1]]
    if (end === 'rotated') h.state.choices = [{ ...h.choices[0],grantRevision:'b' },h.choices[1]]
    if (end === 'unreadable') h.state.choices = null
    if (end === 'expired') h.state.now = h.state.expiresAtMs
    if (end === 'other viewer') h.state.viewer = { ...viewer,account:'other' }
    h.openings[0].reply.resolve(h.openings[0].host)
    await h.settled()
    assert.equal(h.views.length,0,end)
    assert.equal(h.boards(),0,end)
    assert(h.openings[0].signal.aborted,end)
    // The same project with its new grant is still the operator's choice. It opens again.
    assert.equal(h.openings.length,end === 'rotated' ? 2 : 1,end)
    if (end === 'rotated') assert.equal(h.openings[1].choice.grantRevision,'b')
    if (end === 'removed') assert.deepEqual(h.offered(),['Project B'])
    if (['unreadable','expired','other viewer'].includes(end)) assert(!/Project [AB]/.test(h.text()),end)
  }
})

test('a rotated grant replaces the open view', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  await h.show([{ ...h.choices[0],grantRevision:'b' },h.choices[1]])
  assert.equal(h.views[0].view.current(),false)
  assert.equal(h.views.at(-1)!.view.stamp.grantRevision,'b')
  assert.equal(h.name(),'Project A')
})

test('a project that cannot open leaves the others usable', async t => {
  const wrong: [string,(h: ProjectBuild) => ProjectBuild | null][] = [
    ['no host',()=>null],
    ['other project',h=>({ ...h,binding:{ ...h.binding,repository:'studio/b' } })],
    ['other viewer',h=>({ ...h,binding:{ ...h.binding,account:'other' } })],
    ['other actor',h=>({ ...h,binding:{ ...h.binding,actor:'other' } })],
    ['old grant',h=>({ ...h,binding:{ ...h.binding,grantRevision:'old' } })],
    ['other grant',h=>({ ...h,binding:{ ...h.binding,grant:'old' } })],
    ['other instance',h=>({ ...h,binding:{ ...h.binding,instance:'old' } })],
    ['own signal',h=>({ ...h,signal:new AbortController().signal })],
    ['shared history',h=>({ ...h,history:()=>undefined }) as unknown as ProjectBuild],
    ['invalid route',h=>({ ...h,path:'/other' }) as unknown as ProjectBuild],
  ]
  for (const [name,change] of wrong) {
    const h = await setup(t)
    h.state.held = true
    await h.pick('Project A')
    h.openings[0].reply.resolve(change(h.openings[0].host))
    await h.settled()
    reports(h,/could not open/)
    assert(h.openings[0].signal.aborted,name)
    h.state.held = false
    await h.pick('Project B')
    assert.equal(h.boards(),1,name)
  }
  for (const failure of [()=>{ throw Error('private reason') },()=>Promise.reject(Error('private reason'))]) {
    const h = await setup(t), { open } = h.host
    h.host.open = failure
    await h.pick('Project A')
    reports(h,/could not open/)
    assert(!h.text().includes('private'))
    h.host.open = open
    await h.pick('Project A')
    assert.equal(h.boards(),1)
  }
})

test('an opening needs a new epoch', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  const { epoch } = h.openings[0].host.binding
  await h.pick('Project B')
  h.state.held = true
  await h.pick('Project A')
  const { host,reply } = h.openings[2]
  reply.resolve({ ...host,binding:{ ...host.binding,epoch } })
  await h.settled()
  reports(h,/could not open/)
})

test('equal names need a supplied label', async t => {
  const h = await setup(t)
  const [a,b] = h.choices
  const cases: [ProjectChoice[],string[]][] = [
    [[{ ...a,name:'Radar',label:'North' },{ ...b,name:'Radar',label:'South' }],['Radar · North','Radar · South']],
    [[{ ...a,name:'Radar',label:'North' },{ ...b,name:' radar\u200b ',label:'north' }],[]],
    [[{ ...a,name:'Radar',label:'North' },{ ...b,name:'Radar' }],['Radar · North']],
    [[{ ...a,name:'Radar' },{ ...b,name:'Radar' }],[]],
    [[{ ...a,name:'Radar',label:'North' },{ ...b,name:'Radar · North' }],[]],
    [[{ ...a,name:'Radar',label:'North' },b],['Radar · North','Project B']],
    [[a,{ ...a,name:'Again' },b],['Project B']],
    [[a,{ ...b,name:' ' }],['Project A']],
    [[a,{ ...b,grant:'' }],['Project A']],
  ]
  for (const [choices,offered] of cases) {
    h.state.choices = choices
    h.view.refresh()
    assert.deepEqual(h.offered(),offered)
    assert(!h.text().includes('studio/'),'identities are never a label')
  }
  assert.equal(h.openings.length,0)
})

test('a project that becomes ambiguous is cleared, open or still opening', async t => {
  for (const held of [false,true]) {
    const h = await setup(t)
    h.state.held = held
    await h.pick('Project A')
    h.state.choices = [h.choices[0],{ ...h.choices[1],name:'project a' }]
    h.view.refresh()
    h.openings[0].reply.resolve(h.openings[0].host)
    await h.settled()
    assert.equal(h.boards(),0)
    assert.equal(h.views.length,held ? 0 : 1)
    assert.deepEqual(h.offered(),[])
    // Access did not end, so the message must not say so.
    assert.equal(h.note(),'Choose a project with a unique label.')
    h.state.choices = [{ ...h.choices[0],label:'North' },{ ...h.choices[1],name:'project a',label:'South' }]
    h.view.refresh()
    assert.deepEqual(h.offered(),['Project A · North','project a · South'])
    assert.equal(h.openings.length,1,'a label is not a new choice')
  }
})

test('a refresh that removes a project settles an unanswered earlier choice', async t => {
  for (const second of [false,true]) for (const lost of ['A','B']) for (const late of [false,true]) {
    const at = JSON.stringify({ second,lost,late }), open = second ? 'B' : 'A', gone = lost === open
    const h = await setup(t)
    h.state.held = true
    await h.pick('Project A')
    if (second) {
      await h.pick('Project B')
      h.openings[1].reply.resolve(h.openings[1].host)
      await h.settled()
    }
    const answer = async () => { h.openings[0].reply.resolve(h.openings[0].host); await h.settled() }
    if (!late) await answer()
    await h.show(h.choices.filter(row => row.name !== 'Project ' + lost))
    if (late) await answer()
    assert.equal(h.boards(),gone ? 0 : 1,at)
    assert.equal(h.name(),gone ? 'Projects' : 'Project ' + open,at)
    assert(!h.text().includes('Project ' + lost),at)
    assert.equal(h.openings.length,second ? 2 : 1,at)
    if (second) assert(h.views.every(item => item.project === 'studio/b'),at)
    if (gone) assert.match(h.note()!,/ended/,at)
  }
})

test('the message matches the list that is shown', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  const show = (choices: ProjectChoice[] | null) => { h.state.choices = choices; h.view.refresh(); return h.note() }
  assert.match(show([])!,/No projects are available/)
  assert.match(show(null)!,/Projects unavailable/)
  assert.match(show(h.choices)!,/Choose a project/)
  assert.match(show([])!,/No projects are available/)
  assert.match(show([h.choices[0]])!,/Choose a project/)
  assert.equal(h.openings.length,1)
})

test('a stale button checks the current list', async t => {
  const h = await setup(t)
  const [first] = h.root.querySelectorAll('.bp-choice')
  h.state.choices = [h.choices[1]]
  first.dispatchEvent(new Event('click'))
  await h.settled()
  reports(h,/not available/)
  await h.show([h.choices[0]])
  assert.deepEqual(h.offered(),['Project A'])
  assert.equal(h.openings.length,0,'one that remains does not open by itself')
})

test('the list expires by itself', async t => {
  const h = await setup(t,['A'])
  h.state.now = h.state.expiresAtMs-1
  h.view.refresh()
  assert.equal(h.boards(),1)
  h.state.now = h.state.expiresAtMs
  await new Promise(done=>setTimeout(done,20))
  assert.equal(h.boards(),0)
  assert(!h.text().includes('Project A'))
  assert(h.openings[0].signal.aborted)
})

test('Switch project opens and closes the menu without touching Build', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  const view = h.views.at(-1)!.view
  h.toggle()
  assert(h.picker())
  assert.equal(h.boards(),1)
  const escape = Object.assign(new Event('keydown'),{ key:'Escape' })
  h.part('aiur-projects')!.dispatchEvent(escape)
  assert.equal(h.picker(),false)
  h.toggle()
  await h.pick('Project A')
  assert.equal(h.picker(),false)
  assert.equal(h.openings.length,1,'the open project is not opened again')
  assert(view.current())
})

test('choosing the open project drops a revoked name', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  h.toggle()
  h.state.choices = [h.choices[0]]
  await h.pick('Project A')
  assert(!h.text().includes('Project B'))
  assert.equal(h.name(),'Project A')
  assert.equal(h.picker(),false)
  assert.equal(h.openings.length,1)
  assert(h.views.at(-1)!.view.current())
})

test('a stale choice still applies a new grant to the open project', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  h.toggle()
  h.state.choices = [{ ...h.choices[0],grantRevision:'b' }]
  await h.pick('Project B')
  assert(h.openings[0].signal.aborted)
  assert.equal(h.views.at(-1)!.view.stamp.grantRevision,'b')
  assert.equal(h.name(),'Project A')
  assert(!h.text().includes('Project B'))
})

test('a failed opening shows only names from the current list', async t => {
  for (const failure of ['rejects','returns nothing','cannot mount'] as const) for (const lost of ['A','B']) {
    const h = await setup(t), at = failure + ' ' + lost
    h.state.held = true
    await h.pick('Project A')
    const remove = () => { h.state.choices = h.choices.filter(row => row.name !== 'Project ' + lost) }
    const { reply,host } = h.openings[0]
    if (failure === 'cannot mount') reply.resolve(Object.defineProperty(host,'path',{ get() { remove(); throw Error('private reason') } }))
    else {
      remove()
      if (failure === 'rejects') reply.reject(Error('private reason'))
      else reply.resolve(null)
    }
    await h.settled()
    assert(!h.text().includes('Project ' + lost),at)
    assert.match(h.note()!,lost === 'A' ? /ended/ : /could not open/,at)
    assert.equal(h.boards(),0,at)
  }
})

test('access that ends while Build mounts removes the new view', async t => {
  for (const change of ['removed','rotated'] as const) {
    const h = await setup(t)
    h.state.held = true
    await h.pick('Project A')
    const { reply,host } = h.openings[0], { read } = host, [a,b] = h.choices
    host.read = filter => { h.state.choices = change === 'removed' ? [b] : [{ ...a,grantRevision:'b' },b]; return read(filter) }
    reply.resolve(host)
    await h.settled()
    assert.equal(h.boards(),0,change)
    assert(h.openings[0].signal.aborted,change)
    assert.equal(h.openings.length,change === 'rotated' ? 2 : 1,change)
    if (change === 'removed') assert.match(h.note()!,/ended/)
  }
})

// Open Project A with a host that the test changes first.
async function opened(t: TestContext, change: (host: ProjectBuild) => ProjectBuild) {
  const h = await setup(t)
  h.state.held = true
  await h.pick('Project A')
  h.openings[0].reply.resolve(change(h.openings[0].host))
  await h.settled()
  return h
}

test('Build mounts exactly the fields that were checked', async t => {
  const south = frames.get('studio/b')!.binding
  let shared = 0
  // The first read of a field is right. Every later read names another project or session.
  const once = <T extends object>(value: T, key: keyof T, later: unknown) => {
    let reads = 0
    const first = value[key]
    return Object.defineProperty(value,key,{ get:() => reads++ ? later : first })
  }
  for (const [name,change] of [
    ['binding',host => once({ ...host },'binding',{ ...host.binding,project:south.project,repository:south.repository })],
    ['repository',host => ({ ...host,binding:once({ ...host.binding },'repository',south.repository) })],
    ['epoch',host => ({ ...host,binding:once({ ...host.binding },'epoch','other') })],
    ['signal',host => once({ ...host },'signal',new AbortController().signal)],
    ['history',host => once({ ...host,history:undefined },'history',() => { shared++ })],
  ] as [string,(host: ProjectBuild) => ProjectBuild][]) {
    const h = await opened(t,change)
    assert.equal(h.boards(),1,name)
    const { stamp } = h.views[0].view
    assert.deepEqual([stamp.repository,stamp.epoch],['studio/a','mount-1'],name)
    assert.equal(shared,0,name)
    // The epoch that was checked is the one that is used up.
    await h.pick('Project B')
    const { reply,host } = h.openings[1]
    reply.resolve({ ...host,binding:{ ...host.binding,epoch:'mount-1' } })
    await h.settled()
    assert.equal(h.boards(),0,name)
    // The session still ends with the opening.
    h.view.dispose()
    assert(h.views[0].view.lifetime.aborted,name)
    assert.equal(h.views[0].view.current(),false,name)
  }
})

test('a frozen host and a class host both work', async t => {
  const frozen = await opened(t,host => Object.freeze(host))
  assert.equal(frozen.boards(),1)
  const tickets: unknown[] = [], timed: boolean[] = []
  const made = await opened(t,host => {
    // A copy or a derived object loses the private field.
    class Local {
      #host = host
      get path() { return this.#host.path }
      get binding() { return this.#host.binding }
      get signal() { return this.#host.signal }
      get view() { return this.#host.view }
      get panels() { return this.#host.panels }
      now() { return this.#host.now() }
      current() { return this.#host.current() }
      read(filter: Parameters<ProjectBuild['read']>[0]) { return this.#host.read(filter) }
      times() { timed.push(#host in this); return null }
      ticket(item: { title: string }) { assert(this.#host); tickets.push(item.title) }
    }
    return new Local()
  })
  assert.equal(made.boards(),1)
  const { view } = made.views[0], row = Object.values(view.board.sections).flat()[0]
  view.open(row.id,row.identity.generation,view.root)
  assert.deepEqual(tickets,[row.title])
  assert(timed.length && timed.every(Boolean))
  assert(view.interactive)
  assert.equal(frozen.views[0].view.interactive,false,'a host without a ticket panel has none')
})

test('a focus callback can end or change the opening', async t => {
  for (const act of ['dispose','refresh'] as const) {
    const h = await setup(t), name = h.part('bp-name')!, focus = name.focus.bind(name)
    h.root.querySelectorAll('.bp-choice')[0].focus()
    name.focus = () => {
      focus()
      if (act === 'dispose') h.view.dispose()
      else { h.state.choices = [h.choices[1]]; h.view.refresh() }
    }
    let asked = 0
    const { open } = h.host
    Object.defineProperty(h.host,'open',{ get() { asked++; return open } })
    await h.pick('Project A')
    assert.equal(asked,0,act)
    assert.equal(h.openings.length,0,act)
    assert(!h.text().includes('Project A'),act)
  }
})

test('a list without a working deadline is not kept', async t => {
  let limit = Infinity, reads = 0
  const h = await setup(t)
  h.host.list = () => {
    reads = 0
    return { ...viewer,projects:h.choices,get expiresAtMs() { if (++reads > limit) throw Error('private'); return h.state.expiresAtMs } }
  }
  assert(h.view.refresh())
  assert.equal(reads,1)
  const { setTimeout:timer } = window
  Object.assign(window,{ setTimeout() { throw Error('private') } })
  assert.equal(h.view.refresh(),false)
  Object.assign(window,{ setTimeout:timer })
  assert(!h.text().includes('Project A'))
  limit = 0
  assert.equal(h.view.refresh(),false)
})

test('an old button asks an ended session nothing', async t => {
  for (const end of ['dispose','replace'] as const) {
    const h = await setup(t), [button] = h.root.querySelectorAll('.bp-choice'), calls: string[] = []
    if (end === 'dispose') h.view.dispose()
    else h.host.signal = new AbortController().signal
    for (const name of ['list','now'] as const) Object.defineProperty(h.host,name,{ get() { calls.push(name); return () => null } })
    button.dispatchEvent(new Event('click'))
    assert.deepEqual(calls,[],end)
    assert.equal(h.root.children.length,0,end)
  }
})

test('a list that refreshes while it is read does not lose the opening', async t => {
  // The nested refresh happens in one read: before the project is asked for, after the answer or after the mount.
  for (const at of [1,2,3]) for (const via of ['list','now'] as const) for (const change of ['same','removed','rotated'] as const) {
    const h = await setup(t), { list,now } = h.host, [a,b] = h.choices, id = JSON.stringify({ at,via,change })
    let reads = 0, nested = false, done = false
    const during = () => {
      if (done || reads !== at) return
      done = nested = true
      h.state.choices = change === 'same' ? [a,b] : change === 'removed' ? [b] : [{ ...a,grantRevision:'b' },b]
      h.view.refresh()
      nested = false
    }
    h.host.now = () => { if (via === 'now') during(); return now() }
    h.host.list = () => {
      if (!nested) reads++
      const value = list()
      if (via === 'list') during()
      return value
    }
    // The first read belongs to the click, so start counting at the opening.
    reads = -1
    await h.pick('Project A')
    await h.settled()
    assert(done,id)
    assert.notEqual(h.note(),'Opening…',id)
    assert.equal(h.boards(),change === 'removed' ? 0 : 1,id)
    assert.equal(h.text().includes('Project A'),change !== 'removed',id)
    if (change === 'same') assert.equal(h.openings.length,1,id)
    if (change === 'removed') assert(h.openings.every(item => item.choice.repository === 'studio/a'),id)
    if (change === 'rotated') assert.equal(h.views.at(-1)!.view.stamp.grantRevision,'b',id)
  }
})

test('a choice made while the list is read keeps the newer opening', async t => {
  // While the click is read, before the opening, after the answer or after the mount.
  for (const at of [1,2,3,4]) for (const missing of at < 3 ? [false,true] : [false]) {
    const h = await setup(t), { list } = h.host
    const b = h.root.querySelectorAll('.bp-choice')[1]
    let reads = 0
    h.host.list = () => {
      if (++reads === at) {
        h.state.held = true
        if (missing) h.state.choices = [h.choices[0]]
        b.dispatchEvent(new Event('click'))
      }
      return list()
    }
    await h.pick('Project A')
    await h.settled()
    assert.deepEqual(h.openings.map(item => item.choice.name),missing ? [] : at < 3 ? ['Project B'] : ['Project A','Project B'],String(at))
    assert.equal(h.name(),missing ? 'Projects' : 'Project B',String(at))
    assert.equal(h.note(),missing ? 'That project is not available. Choose another.' : 'Opening…',String(at))
    assert.equal(h.boards(),0,String(at))
  }
  // A refresh is not a newer click, even when it ends or reopens the project that was open.
  for (const grantRevision of [undefined,'b']) {
    const h = await setup(t), { list } = h.host, [a,b] = h.choices
    await h.pick('Project B')
    h.host.list = () => {
      h.host.list = list
      h.state.choices = grantRevision ? [a,{ ...b,grantRevision }] : [a]
      h.view.refresh()
      return list()
    }
    await h.pick('Project A')
    assert.equal(h.name(),'Project A')
    assert.equal(h.boards(),1)
  }
})

test('a list that ends the session is not asked the time', async t => {
  const h = await setup(t), { list } = h.host
  h.host.list = () => { h.view.dispose(); return list() }
  let asked = 0
  Object.defineProperty(h.host,'now',{ get() { asked++; return () => 0 } })
  assert.equal(h.view.refresh(),false)
  assert.equal(asked,0)
  assert.equal(h.root.children.length,0)
})

test('an earlier abort listener reaches no project action', async t => {
  type Held = Awaited<ReturnType<typeof opened>>
  const click = (h: Held, css: string) => h.root.querySelector(css)!.dispatchEvent(new Event('click'))
  const actions: [string,(h: Held) => unknown][] = [
    ['current',h => h.views[0].view.current()],
    ['open',h => {
      const { view } = h.views[0], row = Object.values(view.board.sections).flat()[0]
      view.open(row.id,row.identity.generation,view.root)
    }],
    ['refresh',h => h.view.refresh()],
    ['switch',h => click(h,'.bp-switch')],
    ['choose',h => click(h,'.bp-choice')],
  ]
  for (const [name,act] of actions) for (const pending of [false,true]) {
    if (pending && ['current','open','switch'].includes(name)) continue
    const life = new AbortController(), calls: string[] = [], id = name + pending
    let early = () => {}, during: string[] | undefined, ended: boolean | undefined
    // This listener is older than every listener of the project host.
    life.signal.addEventListener('abort',() => early())
    const h = await setup(t,['A','B'],{ signal:life.signal })
    h.state.held = true
    await h.pick('Project A')
    const { reply,host:build,signal } = h.openings[0], log = <T>(call: string, value: T) => { calls.push(call); return value }
    const { list,now } = h.host, { read,current } = build
    build.read = filter => log('read',read(filter))
    build.current = () => log('current',current())
    build.ticket = () => log('ticket',undefined)
    h.host.list = () => log('list',list())
    h.host.now = () => log('now',now())
    if (!pending) { reply.resolve(build); await h.settled(); assert.equal(h.boards(),1,id) }
    early = () => {
      calls.length = 0
      ended = signal.aborted
      act(h as Held)
      during = [...calls]
    }
    life.abort()
    if (pending) { reply.resolve(build); await h.settled() }
    assert.equal(ended,true,id + ' the opening ends with the session')
    assert.deepEqual(during,[],id)
    assert.deepEqual(calls,[],id)
    assert.equal(h.root.children.length,0,id)
    assert.equal(h.openings.length,1,id)
  }
})

type Held = Awaited<ReturnType<typeof setup>>
const ends: [string,(h: Held) => void][] = [
  ['dispose',h => h.view.dispose()],
  ['abort',h => h.life.abort()],
  ['removed',h => { h.state.choices = [h.choices[1]]; h.view.refresh() }],
]

// Report every property lookup and every call. The callback can end the project in the middle of either one.
function traced(target: object, seen: (name: string, call: boolean) => void, path = ''): object {
  const kept = new Map<string,unknown>()
  const proxy: object = new Proxy(target,{ get(own,key) {
    const value: unknown = Reflect.get(own,key), name = path + String(key)
    // A promise looks up then by itself.
    if (typeof key !== 'string' || key === 'then') return value
    // The host's own run reader reaches Build and its views as one object. They check each lookup on it.
    if (path !== 'runs.') seen(name,false)
    const nested = ['binding','links','views','panels','runs'].includes(name)
    if (typeof value !== 'function' && !nested) return value
    if (!kept.has(name)) kept.set(name,nested ? traced(value as object,seen,name + '.') : function (this: unknown, ...args: unknown[]) {
      seen(name,true)
      if (['now','current','read','times','ticket','runs.pin','runs.read'].includes(name)) assert.equal(this,proxy,name + ' keeps its receiver')
      return Reflect.apply(value as () => unknown,own,args)
    })
    return kept.get(name)
  } })
  return proxy
}

test('an ended project gets no further lookup or call from Build', async t => {
  async function run(view: 'Kanban' | 'Timeline', nth: number, end?: (h: Held) => void) {
    const h = await setup(t), called = new Set<string>(), late: string[] = []
    let steps = 0, ended = false, shown: BuildView | undefined
    const step = (name: string, call: boolean) => {
      if (ended) return void late.push((call ? 'call ' : 'read ') + name)
      if (call) called.add(name)
      if (++steps === nth) { ended = true; end?.(h) }
    }
    const { open,list,now,signal } = h.host, slot = () => {}
    h.host.open = (...args) => { step('open',true); return open(...args) }
    // A lost project leaves the picker running, so only an ended picker must stop reading its session. One view is enough for that.
    for (const [name,value] of Object.entries({ list,now,signal })) Object.defineProperty(h.host,name,{ get() {
      if (view === 'Kanban' && (!ended || !h.root.children.length)) step('session ' + name,false)
      return value
    } })
    h.state.held = true
    await h.pick('Project A')
    const [opening] = h.openings
    opening?.reply.resolve(traced({ ...opening.host,view,
      rail:() => ({ save() {} }), times:() => null, get newStarts() { called.add('Runtime'); return slot }, ticket:slot, executor:() => slot,
      links:{ Analytics:slot,Commands:slot }, views:{ Timeline:slot },
      panels:{ usage:slot,workers:slot,revision:slot,status(value: BuildView) { shown = value } },
      runs:{ read:() => null, pin:(row: { id: string, generation: string }) =>
        ({ ticket:row.id,generation:row.generation,run:'run',attempt:'attempt',through:0 }) },
    },step) as ProjectBuild)
    await h.settled()
    if (shown) {
      const row = Object.values(shown.board.sections).flat()[0]
      shown.open(row.id,row.identity.generation,shown.root)
      for (const page of ['Analytics','Commands']) h.root.all().find(item => item.title === page || item.attrs.get('aria-label') === page)?.onclick?.()
    }
    if (!ended) h.view.refresh()
    await h.settled()
    return { h,called,late,ended }
  }
  for (const view of ['Kanban','Timeline'] as const) {
    const healthy = await run(view,0)
    assert.deepEqual([healthy.h.boards(),healthy.called.has('Runtime')],[1,false],'no Runtime control is read')
    for (const name of ['current','now','read','rail','executor','ticket','links.Analytics','links.Commands','runs.pin','runs.read',
      'panels.usage','panels.workers','panels.status','panels.revision',view === 'Kanban' ? 'times' : 'views.Timeline'])
      assert(healthy.called.has(name),view + ' never called ' + name)
    for (const [how,end] of ends) for (let nth=1, more=true; more; nth++) {
      assert(nth < 5000,'the reads are bounded')
      const { h,late,ended } = await run(view,nth,end), at = [view,how,nth].join(' ')
      more = ended
      if (!ended) continue
      assert.deepEqual(late,[],at)
      assert.equal(h.boards(),0,at)
      assert(h.openings.length < 2,at)
      assert.equal(h.part('bp-view')?.children.length ?? 0,0,at)
    }
  }
})

test('List and the menu share one run reading in each paint', async t => {
  const pins: string[] = [], reads: string[] = []
  const h = await opened(t,host => {
    const runs: RunReads = {
      pin(row) { pins.push(row.id); return { ticket:row.id,generation:row.generation,run:'run',attempt:'attempt',through:0 } },
      // Each read gives another answer, so two reads in one paint would disagree.
      read(key) {
        reads.push(key.ticket)
        const stamp = host.current()!, progress = { percent:reads.length,observedMs:host.now(),freshness:'fresh' as const }
        return { stamp,key,expiresAtMs:stamp.expiresAtMs,model:'Model ' + reads.length,
          source:{ position:0,coverage:'complete',freshness:'fresh',progress,phase:'running',terminalRecorded:false,exit:null } }
      },
    }
    return { ...host,runs,view:'List',views:{ List:buildList(runs) },read(filter) {
      const answer = structuredClone(host.read(filter))
      if (answer?.result.kind === 'ready') for (const row of answer.result.sections.now) row.paused = true
      return answer
    } }
  })
  for (const paint of [1,2]) {
    assert.deepEqual([pins.length,reads.length],[paint,paint])
    assert.deepEqual([...new Set(h.text().match(/Model \d+/g))],['Model ' + paint])
    assert.deepEqual([...new Set(h.text().match(/\d+%/g))],[paint + '%'])
    h.view.refresh()
  }
})

test('a ticket that closes while its panel is looked up does not open', async t => {
  for (const change of [false,true]) {
    let reads = 0, shows = 0, at = Infinity
    const h = await opened(t,host => Object.defineProperty(host,'ticket',{ get() {
      if (++reads === at && change) held!.view.refresh()
      return () => { shows++ }
    } }))
    const held: Held | undefined = h, { view } = h.views[0], row = Object.values(view.board.sections).flat()[0]
    reads = 0
    // The panel is looked up once to see that it exists and once for the call.
    at = 2
    view.open(row.id,row.identity.generation,view.root)
    assert(reads >= 2)
    assert.equal(shows,1,change ? 'only the refreshed board opens it' : 'a healthy ticket opens')
  }
})

test('an ended session is not asked after the lookup of a project method', async t => {
  for (const name of ['list','now','open'] as const) for (const [how,end] of ends) {
    if (name !== 'open' && how === 'removed') continue
    const h = await setup(t), method = h.host[name], at = name + ' ' + how
    let calls = 0, armed = true
    Object.defineProperty(h.host,name,{ configurable:true,get() {
      if (armed) { armed = false; end(h) }
      return function (this: unknown, ...args: unknown[]) {
        assert.equal(this,h.host,at)
        calls++
        return Reflect.apply(method,this,args)
      }
    } })
    if (name === 'open') await h.pick('Project A')
    else h.view.refresh()
    await h.settled()
    assert.equal(calls,0,at)
    assert.equal(h.openings.length,0,at)
    assert(!h.text().includes('Project A'),at)
  }
  const h = await setup(t), { open } = h.host
  Object.defineProperty(h.host,'open',{ get:() => function (this: unknown, ...args: Parameters<typeof open>) {
    assert.equal(this,h.host)
    return open(...args)
  } })
  await h.pick('Project A')
  assert.equal(h.boards(),1,'a healthy getter opens')
})

test('the viewer and request keep fields that a copy would miss', async t => {
  class Account { get actor() { return viewer.actor } get account() { return viewer.account } }
  const named = await setup(t,['A'],{ viewer:new Account() })
  assert.equal(named.boards(),1)
  const base = named.choices[0], request = Object.defineProperty({ project:base.project,repository:base.repository },'instance',{ value:'two' })
  const only = (instance: string) => ({ list:()=>({ ...viewer,expiresAtMs:named.state.expiresAtMs,projects:[{ ...base,instance }] }) })
  const other = await setup(t,[],{ requested:request,...only('one') })
  assert.equal(other.openings.length,0,'another instance is not the request')
  const right = await setup(t,[],{ requested:request,...only('two') })
  assert.equal(right.openings.length,1)
})

test('a target that is removed while the old project ends is never opened', async t => {
  for (const tell of [true,false]) for (const change of ['removed','rotated','unreadable'] as const) {
    const h = await setup(t), at = change + tell
    await h.pick('Project A')
    h.openings[0].signal.addEventListener('abort',()=>{
      const [a,b] = h.choices
      h.state.choices = change === 'removed' ? [a] : change === 'rotated' ? [a,{ ...b,grantRevision:'b' }] : null
      if (tell) h.view.refresh()
    },{ once:true })
    await h.pick('Project B')
    assert.equal(h.openings.length,change === 'rotated' ? 2 : 1,at)
    if (change === 'rotated') assert.equal(h.openings[1].choice.grantRevision,'b',at)
    else {
      assert(!h.text().includes('Project B'),at)
      assert.match(h.note()!,change === 'removed' ? /not available/ : /unavailable/,at)
      assert.equal(h.boards(),0,at)
    }
  }
})

test('a refresh updates Build and keeps an open menu and its focus', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  const drawn = h.views.length
  h.toggle()
  const button = h.root.querySelectorAll('.bp-choice')[1]
  button.focus()
  assert(h.view.refresh())
  assert.deepEqual([h.views.length,h.openings.length],[drawn+1,1])
  assert(h.picker())
  assert.equal(h.root.querySelectorAll('.bp-choice')[1],button)
  assert.equal(document.activeElement as unknown,button)
})

test('only a choice inside the host moves the focus', async t => {
  const h = await setup(t,['A'])
  assert.equal(document.activeElement,undefined)
  await h.show([{ ...h.choices[0],grantRevision:'b' }])
  assert.equal(document.activeElement,undefined)
  h.part('bp-switch')!.focus()
  h.state.choices = []
  h.view.refresh()
  assert.equal(document.activeElement as unknown,h.part('bp-name'))
})

test('a stale choice leaves the open project alone', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  const view = h.views[0].view
  h.toggle()
  h.state.choices = [h.choices[0]]
  await h.pick('Project B')
  assert.match(h.note()!,/not available/)
  assert.equal(h.name(),'Project A')
  assert(view.current())
})

test('the end of the session removes everything, twice', async t => {
  for (const end of ['abort','dispose','replaced'] as const) {
    const h = await setup(t)
    await h.pick('Project A')
    const old = h.views.at(-1)!.view, [button] = h.root.querySelectorAll('.bp-choice')
    if (end === 'abort') h.life.abort()
    if (end === 'dispose') { h.view.dispose(); h.view.dispose() }
    if (end === 'replaced') h.host.signal = new AbortController().signal
    h.view.refresh()
    button.dispatchEvent(new Event('click'))
    await h.settled()
    assert.equal(h.root.children.length,0,end)
    assert.equal(old.current(),false,end)
    assert(h.openings[0].signal.aborted,end)
    assert.equal(h.openings.length,1,end)
  }
  const h = await setup(t)
  h.state.held = true
  await h.pick('Project A')
  h.view.dispose()
  h.openings[0].reply.resolve(h.openings[0].host)
  await h.settled()
  assert.equal(h.root.children.length,0)
  assert.equal(h.views.length,0)
})

test('host code that acts while the old project ends keeps one project', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  h.openings[0].signal.addEventListener('abort',()=>h.view.refresh(),{ once:true })
  await h.pick('Project B')
  assert.equal(h.boards(),1)
  assert.equal(h.name(),'Project B')
  h.openings[1].signal.addEventListener('abort',()=>h.view.dispose(),{ once:true })
  await h.pick('Project A')
  assert.equal(h.root.children.length,0)
  assert.equal(h.openings.length,2)
})

test('an invalid viewer or an ended session mounts nothing', async t => {
  const h = await setup(t), ended = AbortSignal.abort()
  for (const change of [{ signal:ended },{ viewer:{ actor:' ',account:'workspace' } }])
    assert.equal(mountBuildProjects(h.root as unknown as HTMLElement,{ ...h.host,...change }),'invalidRoute')
  assert.equal(h.root.children.length,1)
})
