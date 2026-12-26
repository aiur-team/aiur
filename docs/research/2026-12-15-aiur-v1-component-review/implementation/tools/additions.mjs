// BO-79 remains an address for the optional BO-24 account workflows. No tracker or provider access.
import assert from 'node:assert/strict'
import { allowedPaths, byId, graph, inventory, read } from './graph.mts'
import { checkGuide, guideMarkdown } from './guide.mjs'
import { displayName, presentation } from './presentation.mjs'
import { modelLink, repo } from '../integration/model.mts'

const folder = 'additions/login-profiles'
const dir = 'docs/research/2026-12-15-aiur-v1-component-review/implementation'
const archive = repo + '/blob/be8676b3be01919d599e82492bc8e64ec71921fc/'
const code = text => '`' + text + '`'
const status = t => t.tracker === null ? 'Local draft · no GitHub issue' : repo + '/issues/' + t.tracker
const issue = t => t.tracker === null ? status(t) : '[#' + t.tracker + '](' + status(t) + ')'
const commands = ([skill]) => [skill, ...skill.more]
const evidence = 'Record the revision, test command and redacted results for both cases. Distinguish fixtures from live evidence.'
const needs = t => t.depends_on.join(', ') || 'none'
const scope = t => code(t.symbol) + '\n\n- ' + t.owner_paths.map(code).join('\n- ')
const ownerName = row => row.owner + ' · ' + displayName(byId(inventory, row.owner))
const estimate = f => ['Claude account workflows only', `V0 ${f.current}`, `V1 ${f.ready}`,
  `Adapt existing skills (${f.days.join('–')} days)`, `Write the workflows anew (${f.full_days.join('–')} days)`,
  f.confidence + ' confidence'].join(' · ')
const parked = 'The account drafts are parked on branch v1, outside the original launch plan. No implementation or activation is authorized.'

export function validateLoginProfiles(row) {
  const { id, component, owner, guide, finding, tickets, interfaces, method } = row
  assert.equal(id, 'BO-79')
  assert.equal(component, 'login-profiles')
  assert.equal(owner, 'BO-24')
  assert(!inventory.some(t => t.id === id || t.component === component), 'Account workflows have no separate directory entry')
  assert.deepEqual(row.depends_on, [], 'No launch prerequisite')
  assert.deepEqual(row.members, [component])
  assert.equal(row.package, 'components/' + byId(inventory, owner).component + '/')
  assert.equal(row.skill, '/aiur-login')
  assert.equal(row.level, 4)
  assert.equal(row.story.id, id)
  for (const [, peer] of row.when) assert(inventory.some(t => t.id === peer), 'Unknown alternate owner')
  assert.equal(guide.id, id)
  checkGuide(guide)
  assert.equal(guide.config, null, 'Keep login profiles out of project configuration')
  assert(guide.rules.length && guide.judgment.length, 'Describe the user choice and the enforced rules')
  presentation(row, row, row.settings)
  assert.equal(finding.id, id)
  for (const range of [finding.days, finding.full_days]) {
    assert(range.length === 2 && range.every(Number.isSafeInteger) && range[0] > 0 && range[0] <= range[1], 'Invalid effort range')
  }
  for (const field of [row.contract, row.ownership, row.language, row.reuse, row.trigger, row.story.data,
    row.guidance.preference, row.guidance.boundary, finding.works, finding.gap, finding.estimate, finding.test, finding.verification, method.rule])
    assert(typeof field === 'string' && field.trim(), id + ' missing design evidence')
  assert(finding.evidence.length && finding.evidence.every(path =>
    /^[\w-][\w./-]*(?:#L\d+(?:-L\d+)?)?$/.test(path) && !path.includes('..')), 'Invalid V0 evidence')

  const trackers = new Set(graph.tickets.map(t => t.tracker))
  const filedPaths = new Set(graph.tickets.filter(t => t.component === owner)
    .flatMap(t => [...allowedPaths(t)]).map(p => p.toLowerCase()))
  const previous = new Set()
  const paths = new Set()
  assert.deepEqual(tickets.map(t => t.id), ['V1-79-A', 'V1-79-B', 'V1-79-C', 'V1-79-D'])
  for (const t of tickets) {
    assert.equal(t.component, owner)
    if (t.tracker !== null) {
      assert(Number.isSafeInteger(t.tracker) && t.tracker > 0 && !trackers.has(t.tracker), t.id + ' issue number')
      trackers.add(t.tracker)
    }
    assert(Array.isArray(t.depends_on) && new Set(t.depends_on).size === t.depends_on.length &&
      t.depends_on.every(dep => previous.has(dep)), t.id + ' needs an earlier local ticket')
    previous.add(t.id)
    assert(Array.isArray(t.owner_paths) && t.owner_paths.length, t.id + ' missing scope')
    for (const path of t.owner_paths) {
      const local = path.slice(row.package.length).toLowerCase()
      assert(path.startsWith(row.package) && /^[\w./-]+$/.test(local) &&
        local.split('/').every(s => s && s !== '.' && s !== '..'), t.id + ' invalid scope')
      assert(!filedPaths.has(path.toLowerCase()) && !paths.has(local), t.id + ' overlapping scope')
      assert(/^(profiles|skills|scripts|examples)\//.test(local) && !local.endsWith('/package.json'),
        t.id + ' expects an optional workflow inside the registry package')
      paths.add(local)
    }
    for (const field of [t.title, t.symbol, t.acceptance, t.failure])
      assert(typeof field === 'string' && field.trim() && !/[\r\n]/.test(field), t.id + ' missing ticket detail')
    assert.notEqual(t.acceptance, t.failure, t.id + ' needs a distinct failure case')
  }
  assert.equal(method.method, 'Test')
  assert(previous.has(method.ticket), 'Unknown verification ticket')
  assert.deepEqual(interfaces.map(port => port.capability), row.members)
  const [skill] = interfaces
  assert.equal(skill.owner, owner)
  assert.equal(skill.kind, 'skill')
  const operations = commands(interfaces)
  for (const name of [row.skill, ...operations.map(p => p.entry)])
    assert(paths.has('skills' + name + '/skill.md'), name + ' missing from the registry package')
  assert.deepEqual(operations.map(p => p.entry), ['/setup-switch-login', '/new', '/switch-login'])
  assert.deepEqual(operations.map(p => p.packet), tickets.slice(0, 3).map(t => t.id))
  assert(operations.every(p => p.effect.trim()) && skill.reason.trim(), 'Missing operation or effect')
  for (const [i, command] of operations.entries()) {
    assert(row.aliases.includes(command.entry), command.entry + ' missing search alias')
    assert(row.contract.includes(tickets[i].symbol + '('), command.entry + ' missing contract')
  }
  assert.deepEqual(row.optionalSkills.map(p => p.name), ['/artifact-bridge', '/artifact-sync'])
  for (const {name, owner, task} of row.optionalSkills) {
    assert(inventory.some(t => t.id === owner && t.component === 'artifact-bridge'), name + ' needs its bridge owner')
    assert(row.aliases.includes(name) && task.trim(), name + ' missing from login discovery')
    assert(paths.has('skills' + name + '/skill.md'), name + ' needs a packaged route')
  }
  return row
}

export const loginProfiles = validateLoginProfiles(read(folder + '/component.json'))
export const accountSkills = [loginProfiles.skill, ...commands(loginProfiles.interfaces).map(p => p.entry),
  ...loginProfiles.optionalSkills.map(p => p.name)]

export function readLoginProfiles(key, mode = 'brief', row = loginProfiles) {
  const { id, title, tickets, finding, guidance } = row
  const ticket = tickets.find(t => key === t.id || (t.tracker !== null && (key === String(t.tracker) || key === '#' + t.tracker)))
  if (!ticket && ![id, row.component, title, row.skill].includes(key)) return
  const { outcome, example, ownership, language, package: pkg, trigger, reuse } = row
  const spec = dir + '/components/' + id + '.md' + (ticket ? '#' + ticket.id.toLowerCase() : '#design')
  const lines = [ownerName(row), id + ' · ' + title + ' · Optional account workflows', parked,
    'Owner · ' + dir + '/components/' + row.owner + '.md#design\nAccount details · ' + spec]
  const unit = t => t.id + ' · ' + t.title + '\nLocal prerequisites · ' + needs(t)
  const drafts = tickets.every(t => t.tracker === null)
  const list = tickets.map(t => unit(t) + (drafts ? '' : '\n' + status(t)))
  if (!ticket && drafts) lines.push('Local drafts · no GitHub issues filed.')
  if (mode === 'order') {
    lines.push(trigger, ...(ticket ? [unit(ticket), status(ticket)] : list))
  } else if (mode === 'reuse') {
    lines.push(finding.works, reuse, 'Gap · ' + finding.gap, 'Evidence · ' + dir + '/' + folder + '/RESEARCH.md',
      'V0 archive\n' + finding.evidence.map(path => archive + path).join('\n'))
  } else if (ticket) {
    lines.push(unit(ticket), status(ticket), 'Planned scope · ' + scope(ticket),
      'First check · ' + ticket.acceptance, 'Failure case · ' + ticket.failure)
    if (mode === 'brief') lines.push('Evidence · ' + evidence, ownership,
      'Contract · ' + dir + '/' + folder + '/CONTRACT.md', 'Before writing · node docs/v1.mts reuse ' + ticket.id)
  } else {
    lines.push(outcome, example, guidance.preference, guidance.boundary, estimate(finding), finding.estimate, reuse, trigger)
    if (mode === 'brief') lines.push(language + ' · ' + pkg, ownership,
      'Proposed skills · ' + row.skill + '\n' + commands(row.interfaces).map(p => p.entry + ' · ' + p.effect).join('\n'),
      'Optional artifact skills\n' + row.optionalSkills.map(p => p.name + ' → ' + p.owner + ' · ' + p.task).join('\n'),
      'Skills · ' + dir + '/' + folder + '/SKILLS.md',
      ...list, 'Read one brief with node docs/v1.mts ' + tickets[0].id)
  }
  return lines.join('\n\n')
}

export function loginProfilesSpec(row = loginProfiles) {
  const { id, title, tickets, finding, guidance } = row
  const [skill] = row.interfaces
  const operation = port => '- [' + code(port.entry) + '](#' + port.packet.toLowerCase() + ') · ' + port.effect
  const model = modelLink(id)
  const sections = tickets.map(t => [
    '### ' + t.id,
    '**' + t.title + '** · ' + issue(t) + ' · ' + code('node docs/v1.mts ' + (t.tracker ?? t.id)) + model,
    '**Planned scope** · ' + scope(t),
    t.depends_on.length ? 'Needs ' + t.depends_on.map(dep => '[' + dep + '](#' + dep.toLowerCase() + ')').join(', ') : 'Independent first example.',
    '**Acceptance** · ' + t.acceptance,
    '**Failure test** · ' + t.failure,
    '**Evidence** · ' + evidence
  ].join('\n\n'))
  return [
    '# ' + id + ' · ' + title,
    '**Optional account workflows for [' + ownerName(row) + '](' + row.owner + '.md#design).** ' +
      'BO-79 keeps the original links and draft IDs working. The workflows share the registry package.',
    '[Model and account choices](../launch/MODEL-REGISTRY.md) · [Research](../' + folder + '/RESEARCH.md) · [Skills](../' + folder + '/SKILLS.md) · [Contract](../' + folder + '/CONTRACT.md)' + model,
    parked,
    '## Outcome', row.outcome + ' ' + row.example,
    guideMarkdown(row.guide).replace('Use caller inputs directly. No saved settings.', 'Keep login bindings out of project settings. ' + row.story.data),
    '## Design', guidance.preference + ' ' + guidance.boundary, row.ownership,
    row.when.map(([task, peer]) => '[' + task + '](' + peer + '.md#interfaces)').join(' · '),
    '**' + row.level + '/5 · Code-led** · ' + row.language + ' · ' + code(row.package),
    '## Existing work', estimate(finding), finding.estimate, finding.works, '**Risk** · ' + finding.risk, '**Gap** · ' + finding.gap, '**Reuse** · ' + row.reuse,
    '**Evidence limits** · ' + finding.verification,
    '## Interfaces', '**Proposed skill** · ' + code(row.skill) + ' · ' + skill.reason,
    commands(row.interfaces).map(operation).join('\n'),
    '**Optional artifact skills.** Model Registry checks the account for each operation. Artifact Bridge owns artifact data, access and transfer.',
    row.optionalSkills.map(p => '- [' + code(p.name) + '](' + p.owner + '.md#interfaces) · ' + p.task).join('\n'),
    '[Supported actions and recovery](../' + folder + '/CONTRACT.md#artifact-actions)',
    '```text\n' + row.contract.replaceAll('. ', '.\n') + '\n```',
    '## Implementation units', row.trigger, ...sections,
    '## Test scenarios', finding.test, row.method.rule
  ].join('\n\n') + '\n'
}
