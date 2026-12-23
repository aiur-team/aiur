import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'

const plan = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const read = file => readFileSync(plan+file, 'utf8')
const study = () => import('../'+plan+'integration/queue-window.mts')

// Planning fixtures only. These deliberately model missing facts. No host calls.
test('One eligible route, no takeover on incomplete evidence', () => {
  const paths = [
    ['public organization', ['github'], true, true, 'github'],
    ['personal protected', [], true, true, 'protected_pr'],
    ['personal unprotected', [], true, false, 'observe'],
    ['rules unreadable', [], false, true, 'observe'],
    ['personal service unavailable', ['other'], false, true, 'observe'],
    ['personal repo with an existing service', ['zuul'], true, true, 'zuul'],
    ['competing owners', ['github','zuul'], true, true, 'observe'],
    ['unknown service', ['other'], true, true, 'observe']
  ]
  const recognized = ['github','zuul']
  for (const [name, writers, complete, protectedBranch, expected] of paths) {
    const safe = complete && protectedBranch && writers.length <= 1 && writers.every(w => recognized.includes(w))
    assert.equal(safe ? writers[0] ?? 'protected_pr' : 'observe', expected, name)
  }
  const guide = JSON.parse(read('guides/01-13.json')).find(g => g.id === 'BO-11')
  const config = Object.fromEntries(guide.config.entries)
  assert.equal(config.provider, 'auto')
  assert.equal(config.max_speculative_builds, 0)
  assert.equal(config.mode, 'human')
  assert.equal(config.allow_author_merge, false)
})

test('A native group can appear after admission and be replaced without a new entry', () => {
  const admitted = new Map([['e1','8@A'],['e2','9@B']])
  const observed = [
    {entry:'e2', group:null},
    {entry:'e2', group:'G1', base:'B', ids:['e1','e2']},
    {entry:'e2', group:'G2', base:'C', ids:['e2']}
  ]
  const checks = new Map([['G1',{base:'B', members:['8@A','9@B'], outcome:'passed'}]])
  const currentProof = ({group,base,ids}) => {
    const result = checks.get(group)
    return !!result && result.base === base && result.outcome === 'passed' &&
      ids.length === result.members.length && ids.every((id,i) => admitted.get(id) === result.members[i])
  }
  assert(observed.every(r => admitted.has(r.entry)))
  assert.deepEqual(observed.map(currentProof),[false,true,false])
  checks.set('G2',{base:'C', members:['9@B'], outcome:'skipped'})
  assert(!currentProof(observed[2]))
  checks.set('G2',{base:'C', members:['9@B'], outcome:'passed'})
  assert(currentProof(observed[2]))
})

test('Unchanged head and strict freshness admit a stale base', () => {
  const chain = ['B','A','H']
  const approved = {base:'B', head:'H'}
  const naive = (base, head) => head === approved.head && chain.slice(0,chain.indexOf(head)).includes(base)
  assert(naive('A','H'))
  assert.notEqual(approved.base, 'A')
  assert(!naive('A','replacement'))
  // A single-parent candidate still cannot freeze a hold, target or writer.
  const grant = {base:'B', head:'H', ref:'main', generation:1, held:false, approved:true}
  for (const change of [{ref:'other'},{generation:2},{held:true},{approved:false}]) {
    const current = {...grant, ...change}
    assert(naive(current.base, current.head))
    assert.notDeepEqual(current, grant)
  }
})

test('Receipt loss and partial writes never imply success for a missing member', () => {
  // The combined evidence for AB proves nothing about A landed separately.
  const commits = new Map([['S', {members:['A'], tree:'a'}]])
  const matches = ({commit, tree, members}) => {
    const target = commits.get(commit)
    return target?.tree === tree && target.members.length === members.length &&
      members.every((member, i) => target.members[i] === member)
  }
  assert(!matches({commit:'S',tree:'ab',members:['A','B']}))
  assert(!matches({commit:'S',tree:'a',members:['B']}))
  assert(!matches({commit:'lost',tree:'a',members:['A']}))
  assert(matches({commit:'S',tree:'a',members:['A']}))
  commits.set('T', {members:['8@A','9@B'], tree:'ab'})
  const composition = {commit:'T', members:['8@A','9@B'], tree:'ab'}
  assert(matches(composition))
  assert(!matches({...composition, members:['9@B','8@A']}))
  assert(!matches({...composition, members:['8@A','9@C']}))
  assert(!matches({...composition, tree:'a'}))
  const attempts = new Map([['key1','202'],['key2','409'],['key3','enqueued'],['key4','timeout']])
  const switchAllowed = fenced => fenced && attempts.size === 0
  for (const key of [...attempts.keys()]) {
    assert(!switchAllowed(true))
    attempts.delete(key) // explicit reconciliation or proof of no effect
  }
  assert(!switchAllowed(false))
  assert(switchAllowed(true))
})

test('Whole-job reservations bound concurrency and charge invalidated work', async () => {
  const {replay} = await study()
  const offer = {times:[0,0,0], seconds:600, jobs:3, available:6}
  assert.deepEqual(replay(offer, 'fixed'), {p90:20, discarded:0, cost:30, starts:3, invalidated:0, red:0, landed:3})
  // A fails at 10. AB costs 30 wasted minutes. B and C land at 20. Repaired A at 40.
  assert.deepEqual(replay(offer, 'fixed', [0]), {p90:40, discarded:30, cost:50, starts:5, invalidated:1, red:1, landed:3})
  assert.deepEqual(replay(offer, 'fixed', [0],[0]), {p90:35, discarded:15, cost:40, starts:5, invalidated:1, red:1, landed:3})
  assert.deepEqual(replay({...offer, available:5}, 'fixed', [0]), replay({...offer, available:3}, 'adaptive', [0]))
  assert.throws(() => replay({...offer, available:2}, 'fixed'))
  assert.throws(() => replay(offer, 'fixed', [0],[1]))
  assert.throws(() => replay(offer, 'fixed', [3]))
  assert.throws(() => replay(offer, 'fixed', [2,2]))
})

test('The timing fixture reproduces all 210 failure pairs without the V0 checkout', async () => {
  const {arrivals:times} = await import('../'+plan+'integration/queue-trace.mts')
  const {compare} = await study()
  const pairs = times.flatMap((_,i) => times.slice(i+1).map((_,j) => [i,i+j+1]))
  const sample = compare({times, seconds:1800, jobs:1, available:4}, pairs, 0)
  assert.deepEqual(sample, {cases:210, p90:[53.3,70.3], cost:[35.4,35.5], discarded:[54.4,54.7], bothBetter:0})
})

test('Ten provider cases reach exactly the held issues and their owner briefs', async () => {
  const {providerChecks, routeFixture, routeFixtures} = await import('../'+plan+'launch/route-checks.mts')
  const {beforeProviders, beforeDestinations:linked} = await import('../'+plan+'tools/receipt.mts')
  const {tickets} = JSON.parse(read('graph.json'))
  const changed = []
  for (const [i,row] of linked.entries()) {
    const prior = beforeProviders[i]
    const {id, component} = tickets[i]
    const f = routeFixture(id,providerChecks)
    if (!f) { assert.deepEqual(row,prior); continue }
    changed.push(row.number)
    assert.deepEqual({...row,body:prior.body},prior)
    assert(prior.labels.includes('human:todo') && !prior.labels.includes('donate:open'))
    const url = 'https://github.com/aiur-team/aiur/blob/v1/'+plan+f.href
    const allowed = [prior.body+'\n- [ ] ['+f.label+']('+url+') '+f.check]
    if (f.short) allowed.push(prior.body+'\n\n['+f.short+']('+url+')')
    if (prior.body.split(/\s+/).length === 350)
      allowed.push(prior.body.replace('Simulate peers.', '[Simulate peers]('+url+').'))
    assert(allowed.includes(row.body) && row.body.includes(url),id)
    assert(read(f.file).split('\n').some(l => l.startsWith('## ') && l.slice(3).toLowerCase().replaceAll(' ','-') === f.anchor))
    assert(routeFixtures(id).some(g => g.href === f.href && g.check === f.check))
    assert.equal(read('components/'+component+'.md').split(f.check).length, 2, id)
  }
  assert.deepEqual(changed, [9098,9100,9101,9102,9103,9115,9124,9172,9184,9189])
})
