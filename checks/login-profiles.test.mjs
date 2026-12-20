import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { graph, root } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts'
import { loginProfiles, loginProfilesSpec, readLoginProfiles, validateLoginProfiles } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/additions.mjs'

const run = (...args) => execFileSync(process.execPath,
  ['--permission', '--allow-fs-read=.', 'docs/v1.mts', ...args], { encoding: 'utf8', stdio: 'pipe' })
const file = path => readFileSync(root + '/' + path, 'utf8')

test('The Model Registry lookup keeps one route owner and separate estimates for the optional workflows', () => {
  const brief = run('model-registry')
  assert.equal(brief, run('BO-24'))
  assert.equal(brief, run('group-providers'))
  assert.equal(brief, run('Provider Selection'))
  assert.match(brief, /^BO-24 · Model Registry/)
  for (const term of ['registerRoute', 'chooseProvider', 'classifyRoute', 'provider.choose',
    'aiur provider choose', 'route_priority', 'Smart', 'projected surplus',
    'Effort boosts are separate and off by default', 'login-profiles', 'MODEL-REGISTRY.md', 'BO-79',
    '/setup-switch-login', '/new', '/switch-login', '/artifact-bridge', '/artifact-sync'])
    assert(brief.toLowerCase().includes(term.toLowerCase()), term)
  assert.match(brief, /route ranking only/i)
  assert.doesNotMatch(brief, /4–8 days|8–15 days/)
  for (const mode of ['review', 'reuse', 'order']) {
    const text = run(mode, 'model-registry')
    assert.match(text, /BO-24 · Model Registry/)
    assert.match(text, /MODEL-REGISTRY\.md/)
  }
})

test('The filed work retains its paths, original titles and examples under Model Registry', () => {
  const units = graph.tickets.filter(t => t.component === 'BO-24')
  assert.deepEqual(units.map(t => t.tracker), [9148, 9149, 9150, 9151])
  for (const t of units) {
    const brief = run('#' + t.tracker)
    for (const value of [t.id, t.title, t.symbol, ...t.owner_paths, 'BO-24 · Model Registry',
      'components/BO-24.md#' + t.id.toLowerCase(), 'launch/MODEL-REGISTRY.md'])
      assert(brief.includes(value), t.id + ' brief missing ' + value)
    assert.match(t.title, /^Provider Selection — /)
    assert.doesNotMatch(brief, /components\/group-providers\/(profiles|skills)\//)
  }
})

test('Login Profiles opens the optional Model Registry workflows with the old ID and slug', () => {
  const brief = run('BO-79')
  assert.match(brief, /^BO-24 · Model Registry/)
  assert.match(brief, /BO-79 · Login Profiles/)
  assert.match(brief, /components\/BO-24\.md/)
  assert.match(brief, /Claude account workflows only/i)
  assert.match(brief, /4–8 days/)
  assert.match(brief, /8–15 days/)
  assert.doesNotMatch(brief, /components\/login-profiles\/|2–4 days|4–7 days/)
  assert.match(brief, /Claude/)
  assert.match(brief, /[Pp]arked/)
  for (const command of ['/aiur-login', '/setup-switch-login', '/new', '/switch-login'])
    assert(brief.includes(command), command)
  assert.equal(run('login-profiles'), brief)
  assert.equal(run('Login Profiles'), brief)
  for (const mode of ['review', 'reuse', 'order']) {
    const text = run(mode, 'BO-79')
    assert.equal(readLoginProfiles('login-profiles', mode), text.trimEnd())
    assert.match(text, /BO-24 · Model Registry/)
    assert.match(text, /BO-79 · Login Profiles/)
    assert.match(text, /[Pp]arked/)
  }
  assert.throws(() => run('BO-79', '--run'), /Choose one component/)
  assert.throws(() => run('review', 'BO-79', '--run'), /Choose one component/)
  assert.throws(() => run('V1-79-Z'), /Expected pilot/)
  assert.throws(() => run('#null'), /Expected pilot/)
})

test('Both artifact skills route to one optional owner without adding a login prerequisite', () => {
  const brief = readLoginProfiles('BO-79')
  const spec = loginProfilesSpec()
  assert.deepEqual(loginProfiles.depends_on, [])
  assert.equal(loginProfiles.owner, 'BO-24')
  assert.equal(loginProfiles.interfaces[0].owner, 'BO-24')
  assert.equal(loginProfiles.package, 'components/group-providers/')
  assert.deepEqual(loginProfiles.members, ['login-profiles'])
  for (const name of ['/artifact-bridge', '/artifact-sync']) {
    const route = loginProfiles.optionalSkills.find(s => s.name === name)
    assert.equal(route?.owner, 'BO-63')
    assert(brief.includes(name + ' → BO-63'), name + ' missing from brief')
    assert(spec.includes('[`' + name + '`](BO-63.md#interfaces)'), name + ' missing from spec')
    assert(loginProfiles.aliases.includes(name))
  }
  for (const mutate of [
    row => row.optionalSkills.pop(),
    row => { row.optionalSkills[0].owner = 'BO-79' },
    row => { row.optionalSkills[1].name = row.optionalSkills[0].name },
    row => { row.aliases = row.aliases.filter(s => s !== '/artifact-sync') },
    row => { row.optionalSkills[1].task = '' }
  ]) {
    const row = structuredClone(loginProfiles)
    mutate(row)
    assert.throws(() => validateLoginProfiles(row), assert.AssertionError)
  }
})

test('The skill router opens just one reviewed draft and preserves the transfer owner', () => {
  const base = 'additions/login-profiles/'
  const index = file(base + 'SKILLS.md')
  const router = file(base + 'skills/aiur-login/SKILL.md')
  assert(router.includes('disable-model-invocation: true'))
  for (const name of ['setup-switch-login', 'new', 'switch-login', 'artifact-bridge', 'artifact-sync']) {
    const path = name + '/SKILL.md'
    const draft = file(base + 'skills/' + path)
    assert(router.includes('](../' + path + ')'))
    assert(index.includes('](skills/' + path + ')'))
    assert(draft.includes('name: ' + name + '\n') && draft.includes('disable-model-invocation: true'))
    assert(draft.includes('V1 design draft') && draft.includes('../../CONTRACT.md#'))
    if (name.startsWith('artifact-')) {
      assert(draft.includes('../../../../components/BO-63.md#interfaces'))
      assert(file('components/BO-63.md').includes('/' + name))
    }
  }
})

test('Every local draft leads to one current spec unit outside the original filing', () => {
  const { tickets } = loginProfiles
  const spec = file('components/BO-79.md')
  assert.equal(spec, loginProfilesSpec())
  assert.match(spec, /\[BO-24 · Model Registry\]\(BO-24\.md/)
  assert.match(file('components/BO-24.md'), /\]\(BO-79\.md/)
  for (const page of ['README.md', 'REVIEW.md']) {
    assert.match(file(page), /\]\(components\/BO-24\.md/)
    assert.doesNotMatch(file(page), /79 current specifications/)
  }
  for (const page of ['CONTRACT', 'RESEARCH', 'SKILLS'])
    assert(spec.includes('../additions/login-profiles/' + page + '.md'))
  assert.equal(graph.tickets.length, 285)
  assert(!graph.tickets.some(t => t.component === 'BO-79'))
  assert(!file('launch/ORDER.md').includes('V1-79-'))
  assert.deepEqual(tickets.map(t => t.depends_on), [[], ['V1-79-A'], ['V1-79-B'], ['V1-79-C']])
  const order = readLoginProfiles('BO-79', 'order')
  assert.match(order, /outside the original/i)
  for (const t of tickets) {
    assert.equal(t.component, 'BO-24')
    assert(t.owner_paths.every(path => path.startsWith('components/group-providers/')))
    const section = spec.split('### ' + t.id + '\n')[1]?.split('\n### ')[0]
    const brief = run(t.id)
    assert.match(brief, /^BO-24 · Model Registry/)
    assert(order.includes(t.id))
    if (t.tracker === null) {
      assert.match(brief, /Local draft · no GitHub issue/)
      assert.doesNotMatch(brief + section, /\/issues\/|#null|undefined/)
    }
    for (const value of [t.title, t.symbol, ...t.owner_paths, ...t.depends_on,
      t.acceptance, t.failure, 'Evidence', 'redacted results']) {
      assert(section?.includes(value), t.id + ' spec missing ' + value)
      assert(brief.includes(value), t.id + ' brief missing ' + value)
    }
    const target = 'components/BO-79.md#' + t.id.toLowerCase()
    assert(brief.includes(target))
    assert(readLoginProfiles(t.id, 'review').includes(target))
    assert(readLoginProfiles(t.id, 'reuse').includes('RESEARCH.md'))
    assert(readLoginProfiles(t.id, 'order').includes(t.id))
  }
})

test('Only a supplied unique issue number can open a brief or create an issue link', () => {
  const fixture = structuredClone(loginProfiles)
  const ticket = fixture.tickets[0]
  ticket.tracker = Number.MAX_SAFE_INTEGER
  validateLoginProfiles(fixture)
  for (const mode of ['brief', 'order', 'review', 'reuse']) {
    const text = readLoginProfiles(ticket.id, mode, fixture)
    assert.equal(readLoginProfiles(String(ticket.tracker), mode, fixture), text)
    assert.equal(readLoginProfiles('#' + ticket.tracker, mode, fixture), text)
  }
  assert(loginProfilesSpec(fixture).includes('/issues/' + ticket.tracker + ')'))
  assert.equal(readLoginProfiles('null'), undefined)
  for (const value of [0, -1, 1.5, '1', undefined, graph.tickets[0].tracker, ticket.tracker]) {
    fixture.tickets[1].tracker = value
    assert.throws(() => validateLoginProfiles(fixture), /issue number/)
  }
})

test('The account workflows cannot create a new package, take a filed path or save project logins', () => {
  for (const edit of [
    row => { row.owner = 'BO-79' },
    row => { row.interfaces[0].owner = 'BO-79' },
    row => { row.tickets[0].component = 'BO-79' },
    row => { row.package = 'components/login-profiles/' },
    row => row.tickets[0].owner_paths.push(row.package + 'choose.ts'),
    row => row.tickets[0].owner_paths.push(row.package + 'choose.test.ts'),
    row => row.tickets[3].owner_paths.push(row.package + 'package.json'),
    row => row.depends_on.push('BO-01'),
    row => { row.finding.full_days = [8, 4] },
    row => row.tickets[0].depends_on.push('V1-79-B'),
    row => row.tickets[1].depends_on.push('V1-01-A'),
    row => row.tickets[0].owner_paths.push(row.package + '../other.ts'),
    row => row.tickets[0].owner_paths.push(row.tickets[1].owner_paths[0]),
    row => { row.tickets[2].failure = '' },
    row => { row.contract = row.contract.replace('openChat(', 'unowned(') },
    row => { row.interfaces[0].more[0].packet = 'V1-79-A' },
    row => { row.guide.config = {section:'login', entries:[['account','work','Default login']]} }
  ]) {
    const row = structuredClone(loginProfiles)
    edit(row)
    assert.throws(() => validateLoginProfiles(row), assert.AssertionError)
  }
})
