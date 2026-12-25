import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const plan = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const read = file => readFileSync(plan + file, 'utf8')
const brief = id => execFileSync(process.execPath, ['--permission', '--allow-fs-read=.', 'docs/v1.mts', String(id)],
  { encoding: 'utf8', stdio: 'pipe' })

test('the offline cloud lookup distinguishes provider evidence from Aiur coverage', () => {
  const text = brief('cloud')
  assert(text.includes(read('launch/CLOUD.md').trim()))
  for (const section of ['Subscription only', 'Cloud launch', 'Who can message whom', 'Event delivery', 'Recovery', 'Coverage']) {
    assert(text.includes('## ' + section), section)
  }
  for (const name of ['Claude Code', 'Codex', 'Muse', 'OpenRouter', 'Kimi', 'DeepSeek', 'Neon']) {
    assert(text.includes(name), name)
  }
  assert.match(text, /no API key/i)
  assert.match(text, /no live (provider |agent )?(runs|tests|calls)/i)
})

test('only the relevant briefs carry a linked route fixture without authorizing a run', async () => {
  const { routeChecks, routeFixture } = await import('../' + plan + 'launch/route-checks.mts')
  const { beforeDonate: linked, beforeCloud } = await import('../' + plan + 'tools/receipt.mts')
  const tickets = JSON.parse(read('graph.json')).tickets
  const byId = new Map(tickets.map(t => [t.id, t]))
  const affected = new Set(Object.keys(routeChecks).map(id => byId.get(id).tracker))
  for (const [i, row] of linked.entries()) {
    const previous = beforeCloud[i]
    if (affected.has(row.number)) continue
    if ([9259,9260,9261].includes(row.number)) {
      assert.deepEqual({ ...row, body: previous.body }, previous)
      assert(row.body.startsWith(previous.body + '\n\n[TUI comes last]'))
      assert(row.body.endsWith('Ordinary V1 activation rules apply.'))
      assert.doesNotMatch(row.body, /Deferred indefinitely/)
    } else {
      assert.deepEqual(row, previous)
    }
  }
  for (const [id, [anchor, check]] of Object.entries(routeChecks)) {
    const { component, tracker } = byId.get(id)
    const { file, href, label } = routeFixture(id)
    const sections = [...read(file).matchAll(/^## (.+)$/gm)].map(m => m[1].toLowerCase().replaceAll(' ', '-'))
    assert(sections.includes(anchor), id + ' missing guide section')
    const spec = read('components/' + component + '.md').split('### ' + id + '\n')[1].split('\n### ')[0]
    const link = href
    const index = linked.findIndex(row => row.number === tracker)
    const { body, ...current } = linked[index]
    const { body: previous, ...prior } = beforeCloud[index]
    assert.deepEqual(current, prior)
    assert(body.includes('Parked for research') && body.includes(previous), id + ' prior scope')
    for (const view of [spec, body]) {
      assert(view.includes(link) && view.includes(check) && view.includes('[' + label + ']'), id + ' route fixture')
    }
  }
  for (const owner of ['01','09','16','17','18','19','20','24','25','26','49','50','54','77']) {
    assert(Object.keys(routeChecks).some(id => id.startsWith('V1-' + owner + '-')), owner)
  }
  assert.match(brief(9136), /Cloud fixture/)
  assert.doesNotMatch(brief(9065), /Cloud fixture/)
})

test('time and authority survive reconnects in the relevant handoffs', () => {
  assert.match(brief(9062), /remaining time on entry and resume/)
  const recovery = brief(9063)
  assert.match(recovery, /empty lookup precedes a delayed start/)
  assert.match(recovery, /lost turn ID.*fresh thread.*No second turn/i)
  assert.match(brief(9064), /original turn.*status-only reader/i)
  assert.match(brief(9134), /without sending input or starting a worker/)
  for (const id of [9095, 9157]) assert.match(brief(id), /CLOUD.md#published-work/)
  assert.match(brief(9093), /Expiry cannot prove a worker stopped/)
})

test('optional lookup and instruction coverage appear only in the owning brief', () => {
  for (const id of [9105, 9269]) assert.match(brief(id), /CODE-NAVIGATION.md#source-protocol/)
  for (const id of [9215, 9222]) assert.match(brief(id), /Skill selection .*integration\/SKILLS.md#/)
  assert.doesNotMatch(brief(9061), /CODE-NAVIGATION.md|Skill selection /)
})

test('mixed feedback and role changes reach the responsible briefs independently', () => {
  for (const number of [9118, 9288]) assert.match(brief(number), /INTAKE\.md#mixed-feedback/)
  for (const number of [9087, 9088, 9091]) assert.match(brief(number), /INTAKE\.md#shared-handoff/)
  assert.match(brief(9211), /DELEGATION\.md#changing-roles/)
  const runner = brief(9062)
  assert.match(runner, /Recheck changed specialties/)
  assert.match(runner, /spend cap and unknown balance/)
  assert.doesNotMatch(brief(9061), /INTAKE\.md#|OPTIMIZE\.md#check-successful-outcomes/)
  assert.match(brief(9132), /OPTIMIZE\.md#check-successful-outcomes/)
  assert.match(brief(9222), /total tokens per verified outcome/)
})

test('guide checks reach public data, deep links and layout owners', () => {
  assert.match(brief(9272), /GUIDE-PATHS\.md#three-levels/)
  assert.match(brief(9273), /GUIDE-PATHS\.md#runner-example/)
  for (const number of [9242, 9275]) assert.match(brief(number), /GUIDE-PATHS\.md#browser-checks/)
  assert.doesNotMatch(brief(9239), /GUIDE-PATHS\.md/)
})

test('worker and security cases reach the correct briefs without changing a filing or funding work', async () => {
  const { placementChecks, routeChecks, routeFixture } = await import('../' + plan + 'launch/route-checks.mts')
  const { beforeSessions:linked, beforePlacement } = await import('../' + plan + 'tools/receipt.mts')
  const byId = new Map(JSON.parse(read('graph.json')).tickets.map(t => [t.id,t]))
  const changed = linked.filter((row,i) => row !== beforePlacement[i])
  const tickets = Object.keys(placementChecks)
  assert.deepEqual(changed.map(r=>r.number), tickets.map(id=>byId.get(id).tracker))
  for (const id of tickets) {
    assert(!Object.hasOwn(routeChecks,id))
    const { tracker, component } = byId.get(id)
    const { href, label, check, file, anchor } = routeFixture(id)
    const sections = [...read(file).matchAll(/^## (.+)$/gm)].map(m=>m[1].toLowerCase().replaceAll(' ', '-'))
    assert(sections.includes(anchor), id + ' guide target')
    const index = linked.findIndex(r => r.number === tracker)
    const row = linked[index], prior = beforePlacement[index]
    const addition = '- [ ] [' + label + '](https://github.com/aiur-team/aiur/blob/v1/' + plan + href + ') ' + check
    assert.deepEqual(row, {...prior, body:prior.body+'\n'+addition})
    assert(row.body.includes('Parked for research'))
    const spec = read('components/'+component+'.md').split('### '+id+'\n')[1].split('\n### ')[0]
    assert(spec.includes(href) && spec.includes(check), id + ' missing from spec')
  }
  assert.equal(routeFixture('__proto__'),undefined)
  for (const owner of ['10','11','14','30','33','51','59','62'])
    assert(tickets.some(id => id.startsWith('V1-'+owner+'-')),owner)
})

test('managed local tabs supplement only the affected parked briefs and preserve earlier checks', async () => {
  const { sessionChecks, routeFixtures } = await import('../' + plan + 'launch/route-checks.mts')
  const { beforeSessions, beforeWalkthrough:linked } = await import('../' + plan + 'tools/receipt.mts')
  const tickets = JSON.parse(read('graph.json')).tickets
  const sessions = brief('sessions')
  assert(sessions.includes(read('launch/SESSIONS.md').trim()))
  assert.match(sessions, /never pop up an OS window/i)
  assert.match(sessions, /No generic keystroke injection/)
  assert.match(sessions, /No tmux, gateway enrollment or .* prerequisite for independent runs/)
  const changed = linked.filter((row,i) => row !== beforeSessions[i])
  assert.deepEqual(changed.map(r=>r.number), [9063,9204,9207,9257,9260,9302,9303,9304])
  for (const {id,tracker,component} of tickets.filter(t => Object.hasOwn(sessionChecks,t.id))) {
    const [anchor,check] = sessionChecks[id]
    const index = linked.findIndex(r => r.number === tracker)
    const row = linked[index], prior = beforeSessions[index]
    const href = 'launch/SESSIONS.md#'+anchor
    assert(sessions.split('\n').some(s => s.toLowerCase().replaceAll(' ', '-') === '##-'+anchor))
    assert(row.body.includes('Parked for research'))
    assert.deepEqual(row,{...prior,body:prior.body+'\n- [ ] [Sessions](https://github.com/aiur-team/aiur/blob/v1/'+plan+href+') '+check})
    const spec = read('components/'+component+'.md').split('### '+id+'\n')[1].split('\n### ')[0]
    for(const fixture of routeFixtures(id)) {
      assert(spec.includes(fixture.href) && spec.includes(fixture.check), id + ' missing from spec')
    }
  }
  assert.match(brief(9063), /Cloud fixture .*Sessions ·/s)
  assert.match(brief(9257), /Roles .*Sessions ·/s)
  assert.doesNotMatch(brief(9061), /Sessions ·/)
})

test('the factory walkthrough reaches parked issues, component rules and offline handoffs', async () => {
  const { walkthroughChecks, routeFixture } = await import('../' + plan + 'launch/route-checks.mts')
  assert.ok(Array.isArray(walkthroughChecks), 'walkthrough missing')
  const { beforeWalkthrough, beforeStartNotes:linked } = await import('../' + plan + 'tools/receipt.mts')
  const touched = new Set()
  const tickets = JSON.parse(read('graph.json')).tickets
  for (const cases of walkthroughChecks) for (const id of Object.keys(cases)) {
    const {file, anchor, check, href} = routeFixture(id, cases)
    assert.ok(read(file).split('\n').some(h => h.toLowerCase().replace(/^## /,'').replaceAll(' ', '-') === anchor), file + '#' + anchor)
    const i = tickets.findIndex(t => t.id === id)
    assert(i >= 0, id)
    const old = beforeWalkthrough[i], current = linked[i]
    assert.match(old.body, /Parked for research/)
    assert(current.body.startsWith(old.body) && current.body.includes(plan + href), id)
    assert.deepEqual(current, {...old, body:current.body})
    const spec = read('components/' + tickets[i].component + '.md').split('### ' + id + '\n')[1].split('\n### ')[0]
    assert.ok(spec.includes(check) && spec.includes(href), id + ' scope and check')
    touched.add(i)
  }
  assert.equal(touched.size, 46)
  assert.deepEqual(linked.flatMap((r,i)=>r!==beforeWalkthrough[i]?[i]:[]),[...touched].sort((a,b)=>a-b))
  const text = brief(9062)
  assert.match(text, /PROGRESS.md#local-progress/)
  assert.match(text, /MODEL-REGISTRY.md#/)
})

test('a contribution brief inherits the start note preference from setup', async () => {
  const { beforeQuarter:linked } = await import('../' + plan + 'tools/receipt.mts')
  const active = linked.filter(r => r.labels.includes('donate:open'))
  assert.deepEqual(active.map(r => r.number), [9065, 9140, 9156, 9176, 9219, 9324])
  const note = 'If enabled at setup, post only the model ID before editing.'
  for (const row of active) {
    for (const text of [row.body, brief(row.number)]) {
      assert(text.includes(note), String(row.number))
      assert.doesNotMatch(text, /Announce model before editing|ask (again|before)/i)
      assert.match(text, /Draft fork PR.+Agents review.+Human owner/)
    }
  }
})

test('the planning entry point fits the publishing limit and resolves only known guide names', () => {
  const source = readFileSync('docs/v1.mts', 'utf8')
  assert(source.trimEnd().split('\n').length <= 500, 'The main publication limit is 500 lines')
  for (const name of ['toString', '__proto__', '../V1.md']) {
    assert.throws(() => brief(name), err => err.stderr.includes('Expected pilot'))
  }
})
