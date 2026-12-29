import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { projectFrame } from './examples/build/projects.mts'
import { simulatedDOM } from './test/simulated-dom.ts'
import type { BuildView } from './src/build.ts'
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

test('a request that matches two instances is ambiguous', async t => {
  const h = await setup(t,[],{ requested:{ project:'studio/a',repository:'studio/a' } })
  const { binding } = frames.get('studio/a')!
  const base = { project:'studio/a',repository:'studio/a',grant:binding.grant,grantRevision:'a' }
  for (const requested of [{ project:'studio/a',repository:'studio/a' },{ project:'studio/a',repository:'studio/a',instance:'two' }]) {
    const next = await setup(t,[],{ requested,list:()=>({ ...viewer,expiresAtMs:h.state.expiresAtMs,projects:[
      { ...base,instance:'one',name:'One' },{ ...base,instance:'two',name:'Two' }] }) })
    assert.equal(next.openings.length,'instance' in requested ? 1 : 0)
    if ('instance' in requested) assert.equal(next.openings[0].choice.instance,'two')
  }
})

test('losing the open project clears it and never opens the last one', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  const old = h.views.at(-1)!.view
  h.state.choices = [h.choices[1]]
  h.view.refresh()
  await h.settled()
  reports(h,/ended/)
  assert.equal(old.current(),false)
  assert(h.openings[0].signal.aborted)
  assert.equal(h.openings.length,1)
  assert(!/Project A|North/.test(h.text()))
  // Its return is not a new choice.
  h.state.choices = h.choices
  h.view.refresh()
  await h.settled()
  assert.equal(h.openings.length,1)
  await h.pick('Project B')
  assert.equal(h.name(),'Project B')
})

test('a removed project stays closed when only one was ever offered', async t => {
  const h = await setup(t)
  h.state.choices = [h.choices[0]]
  h.view.refresh()
  await h.settled()
  assert.equal(h.openings.length,0)
  assert.deepEqual(h.offered(),['Project A'])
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
  h.state.choices = [{ ...h.choices[0],grantRevision:'b' },h.choices[1]]
  h.view.refresh()
  await h.settled()
  assert.equal(h.views[0].view.current(),false)
  assert.equal(h.views.at(-1)!.view.stamp.grantRevision,'b')
  assert.equal(h.name(),'Project A')
})

test('a project that cannot open leaves the others usable', async t => {
  const wrong: [string,(h: ProjectBuild) => ProjectBuild | null][] = [
    ['no host',()=>null],
    ['other project',h=>({ ...h,binding:{ ...h.binding,repository:'studio/b' } })],
    ['other viewer',h=>({ ...h,binding:{ ...h.binding,account:'other' } })],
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
    h.state.choices = h.choices.filter(row => row.name !== 'Project ' + lost)
    h.view.refresh()
    await h.settled()
    if (late) await answer()
    assert.equal(h.boards(),gone ? 0 : 1,at)
    assert.equal(h.name(),gone ? 'Projects' : 'Project ' + open,at)
    assert(!h.text().includes('Project ' + lost),at)
    assert.equal(h.openings.length,second ? 2 : 1,at)
    if (second) assert(h.views.every(item => item.project === 'studio/b'),at)
    if (gone) assert.match(h.note()!,/ended/,at)
  }
})

test('refresh updates the open Build view', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  const drawn = h.views.length
  assert(h.view.refresh())
  assert.equal(h.views.length,drawn+1)
  assert.equal(h.openings.length,1)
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

test('a list that arrives later still opens the sole project', async t => {
  const h = await setup(t,[])
  h.state.choices = null
  h.view.refresh()
  assert.match(h.note()!,/Projects unavailable/)
  h.state.choices = (await setup(t,['A'])).choices
  h.view.refresh()
  await h.settled()
  assert.equal(h.boards(),1)
})

test('a stale button checks the current list', async t => {
  const h = await setup(t)
  const [first] = h.root.querySelectorAll('.bp-choice')
  h.state.choices = [h.choices[1]]
  first.dispatchEvent(new Event('click'))
  await h.settled()
  assert.equal(h.openings.length,0)
  reports(h,/not available/)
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

test('a refresh keeps an open menu and its focus', async t => {
  const h = await setup(t)
  await h.pick('Project A')
  h.toggle()
  const button = h.root.querySelectorAll('.bp-choice')[1]
  button.focus()
  h.view.refresh()
  assert(h.picker())
  assert.equal(h.root.querySelectorAll('.bp-choice')[1],button)
  assert.equal(document.activeElement as unknown,button)
})

test('only a choice inside the host moves the focus', async t => {
  const h = await setup(t,['A'])
  assert.equal(document.activeElement,undefined)
  h.state.choices = [{ ...h.choices[0],grantRevision:'b' }]
  h.view.refresh()
  await h.settled()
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
  for (const change of [{ signal:ended },{ viewer:{ actor:' ',account:'workspace' } }]) {
    assert.equal(mountBuildProjects(h.root as unknown as HTMLElement,{ ...h.host,...change }),'invalidRoute')
  }
  assert.equal(h.root.children.length,1)
})
