import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { request, type Authority, type Project } from '../request/request-service/open.ts'
import { request as commands, type ResponseAuthority } from '../request/request-service/respond.ts'
import { bindNavigation, type NavigationContext, type NavigationSelection } from './navigation.ts'
import type { Scope, Route } from './shell.ts'

// Simulated browser and host grants. Drive the actual shell and owner callbacks.
class Element extends EventTarget {
  textContent = ''
  scrollTop = 0
  children: Element[] = []
  ownerDocument = {
    createElement: (): Element => {
      const node = new Element()
      node.ownerDocument = this.ownerDocument
      return node
    },
    activeElement: undefined as Element | undefined,
  }
  append(...items: Element[]) {
    for (const item of items) item.ownerDocument = this.ownerDocument
    this.children.push(...items)
  }
  replaceChildren(...items: Element[]) { this.children = []; this.append(...items) }
  remove() {}
  setAttribute() {}
  contains(value?: Element): boolean { return this === value || this.children.some(child => child.contains(value)) }
  all(): Element[] { return [this,...this.children.flatMap(child => child.all())] }
  focus() { this.ownerDocument.activeElement = this }
  id = ''
  querySelectorAll() { return this.all().filter(el => el.id) }
  querySelector() { return this.all().find(item => item.textContent === 'Build Order') }
  getAttribute() { return null }
}

const scope: Scope = { actor:'Kim', account:'studio', project:'game', repository:'A', grantRevision:'g1' }
const route: Route = { view:'Build Order', path:['42'], filter:'open', focus:'', scrollTop:0 }
const current = { scope, designRevision:'6' }
function setup() {
  const host = new Element(), root = host as unknown as HTMLElement
  const seen: NavigationContext[] = [], calls: string[] = []
  let granted = true
  const options: NavigationSelection = {
    route, designRevision:'6', current:true,
    slots:[{ id:'Build Order', version:'1', slot:'page', mount(ctx) {
      seen.push(ctx)
      ctx.root.textContent = ctx.scope.repository
      return () => {}
    } }],
    allows: next => next.path.length === 0 || (next.path[0] === '42' && granted),
    actions:[{ ...current, owner:'Build Order', id:'request', revision:'R1',
      allowed: next => granted && next.path[0] === '42', invoke() { calls.push('A/R1') } }],
  }
  const nav = bindNavigation({ root, scope, ...options })
  assert.ok(nav !== 'invalidRoute')
  return { host, seen, nav, options, calls, revoke() { granted = false } }
}

test('A/42 to B/42 and back drops a late reply and cannot replay a Request even under the original login', async () => {
  const { nav, seen, options, calls, host } = setup()
  const [first] = seen
  const late = Promise.withResolvers<string>()
  const result = late.promise.then(title => first.present(current, root => { root.textContent = title }))
  const b = { ...scope, repository:'B' }
  assert.equal(nav.replaceScope(b,options),true)
  late.resolve('Restricted title')
  assert.equal(await result,false)
  assert.ok(first.signal.aborted)
  assert.equal(first.act('request','R1'),false)
  const second = seen.at(-1)!
  assert.equal(second.act('request','R1'),false)
  assert.equal(second.present(current, () => assert.fail('wrong repository')),false)
  assert.equal(second.present({scope:b,designRevision:'6'},root => { root.textContent = 'B/42' }),true)
  assert.ok(host.all().some(el => el.textContent === 'B/42'))
  assert.equal(nav.back(),false)
  nav.replaceScope(scope,options)
  assert.equal(first.present(current, () => assert.fail('old A')),false)
  assert.equal(first.act('request','R1'),false)
  assert.equal(seen.at(-1)!.act('request','R1'),true)
  assert.deepEqual(calls,['A/R1'])
  assert.ok(!host.all().some(el => el.textContent === 'Restricted title'))
  nav.dispose()
})

test('changing only the grant, actor, instance, account, project or design revision retires every handle', () => {
  for (const changed of [{grantRevision:'g2'},{actor:'Sam'},{account:'other'},{instance:'remote'},{project:'art'},{}]) {
    const {nav,seen,options,calls,host} = setup()
    const first = seen[0]
    first.present(current, root => { root.textContent = 'old action' })
    first.navigate({ ...route, filter:'closed' })
    const prior = seen.at(-1)!
    nav.replaceScope({ ...scope, ...changed },{ ...options, designRevision:Object.keys(changed).length ? '6' : '7' })
    assert.equal(nav.back(),false)
    assert.equal(prior.act('request','R1'),false)
    assert.equal(seen.at(-1)!.act('request','R1'),false)
    assert.equal(prior.present(current, () => assert.fail('misrouted')),false)
    assert.ok(!host.all().some(el => el.textContent === 'old action'))
    assert.deepEqual(calls,[])
    nav.dispose()
  }
})

test('the saved dashboard replay restores F at 240px with focus and filter, then skips a withdrawn selection', () => {
  const guide = readFileSync('components/dashboard/design/slots.md','utf8')
  const saved: { scope: Scope, history: Route[] } = JSON.parse(guide.split('```json')[1].split('```')[0])
  const [all,epic,feature,summary] = saved.history
  const host = new Element(), seen: NavigationContext[] = []
  const allowed = new Set(saved.history.map(item => JSON.stringify(item.path)))
  const nav = bindNavigation({ root:host as unknown as HTMLElement, scope:saved.scope, designRevision:'6',
    route:all, allows:next => allowed.has(JSON.stringify(next.path)),
    slots:[{id:'Build Order',version:'1',slot:'page',mount(ctx) {
      const link = ctx.root.ownerDocument.createElement('button')
      link.id = ctx.route.focus
      ctx.root.append(link)
      seen.push(ctx)
      return () => {}
    }}] })
  assert.ok(nav !== 'invalidRoute')
  assert.equal(nav.navigate(epic),true)
  assert.equal(nav.navigate({ ...feature, scrollTop:0, focus:'', filter:'all' }),true)
  const from = seen.at(-1)!
  from.save(feature)
  from.navigate(summary)
  from.save({ ...feature, filter:'stale' })
  assert.equal(nav.back(),true)
  const returned = seen.at(-1)!
  assert.deepEqual(returned.route,feature)
  assert.equal(returned.root.scrollTop,240)
  assert.equal(host.ownerDocument.activeElement?.id,'blocker-X')
  assert.equal(nav.back(),true)
  assert.deepEqual(seen.at(-1)!.route,epic)
  assert.equal(nav.navigate(summary),true)
  allowed.delete(JSON.stringify(epic.path))
  assert.equal(nav.back(),true)
  assert.deepEqual(seen.at(-1)!.route,{ ...all, focus:'' })
  assert.ok(host.all().some(node => node.textContent === 'The previous selection is unavailable.'))
  assert.equal(nav.navigate({ ...all, path:['https://private.example'] }),false)
  nav.dispose()
})

test('an action is local to its owner, current revision and allowed selection. Chat and delayed keys cannot write', () => {
  const {nav, seen, options, calls, revoke} = setup()
  let chat: NavigationContext | undefined
  const slots: NavigationSelection['slots'] = [...options.slots, { id:'Chat', slot:'panel', version:'1',
    mount(ctx) { chat = ctx; return () => {} } }]
  nav.replaceScope(scope, { ...options, slots })
  const page = seen.at(-1)!
  assert.equal(chat!.act('request','R1'),false)
  assert.equal(page.act('request','R0'),false)
  assert.equal(page.present({} as typeof current, () => assert.fail('ambiguous update')),false)
  const release = page.act
  nav.replaceScope({ ...scope, repository:'B' }, options)
  assert.equal(release('request','R1'),false)
  nav.replaceScope(scope,options)
  const next = seen.at(-1)!
  revoke()
  assert.equal(next.act('request','R1'),false)
  assert.equal(next.present(current, () => assert.fail('revoked')),false)
  assert.deepEqual(calls,[])
  nav.dispose()
})

test('a browser history failure cannot leave restricted content or a live action on screen', () => {
  const host = new Element(), entries: unknown[] = []
  let fail = false, currentPage: NavigationContext | undefined
  const browser = Object.assign(new EventTarget(), { history:{
    replaceState(state: unknown) {
      if (fail) throw Error('browser disabled')
      entries.push(state)
    },
    pushState(state: unknown) { entries.push(state) },
  } })
  const nav = bindNavigation({root:host as unknown as HTMLElement,scope,route,designRevision:'6',browser:browser as unknown as Window,
    allows:()=>true,slots:[{ id:'Build Order',slot:'page',version:'1',mount(ctx) {
      currentPage = ctx
      ctx.root.textContent = 'Private'
      return () => {}
    }}]})
  assert.ok(nav !== 'invalidRoute')
  nav.navigate({ ...route, filter:'restricted title' })
  assert.ok(!JSON.stringify(entries).includes('restricted title'))
  assert.equal(entries.length,2)
  fail = true
  assert.equal(nav.replaceScope({ ...scope,grantRevision:'g2' }),false)
  assert.ok(currentPage!.signal.aborted)
  assert.equal(host.children.length,0)
  assert.equal(nav.back(),false)
  nav.dispose()
})

test('an earlier mount cannot confirm a sibling action during teardown', () => {
  const host = new Element(), calls: string[] = []
  let stale: NavigationContext | undefined
  const nav = bindNavigation({ root:host as unknown as HTMLElement, ...current, current:true,
    route, allows:()=>true, slots:[
      { id:'Build Order', slot:'page', version:'1', mount() { return () => { stale?.act('reply','R1') } } },
      { id:'Request', slot:'panel', version:'1', mount(ctx) { stale = ctx; return () => {} } },
    ], actions:[{ ...current, owner:'Request', id:'reply', revision:'R1',
      allowed:()=>true, invoke() { calls.push('stale') } }] })
  assert.ok(nav !== 'invalidRoute')
  nav.navigate({ ...route, path:['43'] })
  assert.deepEqual(calls,[])
  nav.dispose()
})

test('an explicit current Request produces one receipt after a switch. A fresh viewer recovers it without replay', () => {
  // The Request owner is real. The transactional host, clocks and users are simulated.
  const project: Project = { history:new Map(), receipts:new Map(), notifications:new Map(), gaps:[] }
  const read: Authority = { transact: (_, apply) => apply(project, 'Kim', 0) }
  const respond: ResponseAuthority = { transact: (_, apply) => apply(project, {kind:'user',id:'Kim'}) }
  const question = { request_id:'R', revision:1, key:'plan', question:'Ship this revision?', options:['yes','no'],
    evidenceHash:'board/6', responder:{user:'Kim'}, blocking:true, requiredEffect:{step:'release',reason:'review'} }
  assert.equal(typeof request.open(read, question),'object')
  const seen: NavigationContext[] = []
  const replies: string[] = []
  function board(revision: number): NavigationSelection {
    const designRevision = String(revision + 5)
    return { route, designRevision, current:true, allows:()=>true, slots:[
      { id:'Build Order', slot:'page', version:'1', mount:()=>()=>{} },
      { id:'Request', slot:'panel', version:'1', mount(ctx) {
        seen.push(ctx)
        const response = request.read(read,'R')
        if (typeof response === 'object' && response.revision === revision)
          ctx.root.textContent = response.command?.receipt ?? 'Needs review'
        return () => {}
      } },
    ], actions:[{ owner:'Request', id:'approve', scope, designRevision, revision:String(revision),
      allowed:()=>true, invoke() {
        const ack = commands.respond(respond,{ request_id:'R',revision,choice:'yes',key:'approve' })
        if (typeof ack === 'object') replies.push(ack.receipt)
      } }] }
  }
  const host = new Element()
  const nav = bindNavigation({ root:host as unknown as HTMLElement, scope, ...board(1) })
  assert.ok(nav !== 'invalidRoute')
  const old = seen[0]
  assert.equal(typeof request.open(read,{...question, revision:2, key:'plan2', evidenceHash:'board/7'}),'object')
  nav.replaceScope(scope,board(2))
  assert.equal(old.act('approve','1'),false)
  assert.equal(seen.at(-1)!.act('approve','1'),false)
  assert.equal(seen.at(-1)!.act('approve','2'),true)
  assert.equal(replies.length,1)
  nav.replaceScope({ ...scope, actor:'Sam' })
  assert.ok(!host.all().some(el => el.textContent === replies[0]))
  nav.replaceScope(scope,board(2))
  assert.ok(host.all().some(el => el.textContent === replies[0]))
  assert.equal(replies.length,1)
  nav.dispose()
})

test('a Build alias uses the authorized resolved view. A changed slot label cannot borrow another owner’s grant', () => {
  const host = new Element(), observed: string[] = []
  let timeline: NavigationContext | undefined
  const slot = { id:'Timeline', version:'1', slot:'page' as const,
    mount(ctx: NavigationContext) { timeline = ctx; return () => {} } }
  const nav = bindNavigation({
    root:host as unknown as HTMLElement,...current,current:true,route:{ ...route, path:[],view:'/build' },
    allows:next => next.view === 'Timeline',
    slots:[slot],
    actions:[{ ...current, owner:'Request', id:'yes',revision:'1',
      allowed:()=>true, invoke:()=>{ observed.push('wrong owner') } }],
  })
  assert.ok(nav !== 'invalidRoute')
  assert.equal(timeline!.present(current,()=>{ observed.push('Timeline') }),true)
  slot.id = 'Request'
  assert.equal(timeline!.act('yes','1'),false)
  assert.deepEqual(observed,['Timeline'])
  nav.dispose()
})

test('a delayed queue key cannot cross repositories. The current B operation reaches the same owner with or without chat', () => {
  function trace(chat: boolean) {
    const { nav, seen, options } = setup()
    const later = seen[0].act
    const b = { ...scope, repository:'B', actor:'member-'.repeat(256) }
    const receipts: string[] = []
    const slots: NavigationSelection['slots'] = [...options.slots]
    const sidecar = { id:'Chat', version:'1', slot:'panel' as const, mount:()=>()=>{} }
    nav.replaceScope(b,{...options, slots:chat ? [...slots,sidecar] : slots, actions:[
      { owner:'Build Order',id:'move',scope:b,designRevision:'6',revision:'queue/B/7',allowed:()=>true,
        invoke:()=>{ receipts.push('B/7') } },
    ]})
    assert.equal(later('move','queue/B/7'),false)
    assert.equal(later('request','R1'),false)
    const here = seen.at(-1)!
    assert.equal(here.present({ ...current, scope:b },root=>{ root.textContent='B/42 and unticketed work' }),true)
    assert.equal(here.act('move','queue/B/7'),true)
    nav.dispose()
    return receipts
  }
  assert.deepEqual(trace(false),['B/7'])
  assert.deepEqual(trace(true),['B/7'])
})
