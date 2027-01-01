import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = join(import.meta.dirname, '..')
const plan = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const read = file => readFileSync(join(root, file), 'utf8')
const guide = read('CONTRIBUTING.md')
const section = title => guide.split('## ' + title + '\n')[1].split('\n## ')[0]
const lines = [...section('Show what the change establishes').matchAll(/^\| (\w+) \|/gm)]
  .map(m => m[1]).filter(name => name !== 'Line')

const cli = (...args) => execFileSync(process.execPath, [join(root, 'docs/v1.mts'), ...args], { encoding: 'utf8' })
const roles = new Map()
function role(name) {
  if (!roles.has(name)) roles.set(name, cli('role', name))
  return roles.get(name)
}

test('delegated roles link to the checked out guides from the repository root', () => {
  for (const name of ['lead', 'research', 'code', 'review', 'design', 'image', 'audio']) {
    const text = role(name)
    assert.deepEqual([...text.matchAll(/^## (.+)$/gm)].map(match => match[1]), [name])
    assert(text.includes('](' + plan + 'launch/DELEGATION.md#changing-roles)'), name)
    for (const [, link, section] of text.matchAll(/\]\(([^#)]+)(?:#([^)]+))?\)/g)) {
      const branch = 'https://github.com/aiur-team/aiur/blob/v1/'
      const file = link.startsWith(branch) ? link.slice(branch.length) : link
      if (['CONTRIBUTING.md', 'SECURITY.md'].includes(file))
        assert.equal(link, branch + file, 'keep the V1 policy on the website mirror')
      assert(!file.includes(':') && !file.startsWith('/') && !file.includes('..'), file)
      const page = read(file)
      if (section) {
        const headings = [...page.matchAll(/^##+ (.+)$/gm)].map(m => m[1].toLowerCase().replaceAll(' ', '-'))
        assert(headings.includes(section), name + ' links to ' + file + '#' + section)
      }
    }
  }
})

test('writers and reviewers all reach the one evidence list', () => {
  for (const heading of ['Before coding', 'Show what the change establishes', 'Keep the record current', 'Review the claim']) assert(guide.includes('## ' + heading + '\n'))
  const start = 'CONTRIBUTING.md#before-coding'
  const writer = 'CONTRIBUTING.md#show-what-the-change-establishes', reviewer = 'CONTRIBUTING.md#review-the-claim'
  for (const [text, link] of [[read('AGENTS.md'), writer], [read('components/donate/SKILL.md'), writer],
    [read('components/donate/PR.md'), writer], [role('code'), writer], [role('review'), reviewer], [read('SECURITY.md'), reviewer], [read('README.md'), 'CONTRIBUTING.md'],
    [read('components/donate/SKILL.md'), 'CONTRIBUTING.md#keep-the-record-current'],
    [read('AGENTS.md'), start], [role('code'), start], [cli('9061'), start], [cli('9061'), 'role review']])
    assert(text.includes(link), link)
})

test('the Donate form asks for every line, in the same order', () => {
  const form = [...read('components/donate/PR.md').matchAll(/^\| (\w+) \|/gm)].map(m => m[1])
  assert.equal(lines.length, 6)
  assert.deepEqual(form.filter(name => lines.includes(name)), lines)
})

test('evidence kinds match the verification procedure', () => {
  const kinds = [...section('Name the kind of evidence').matchAll(/^\| [^|]+ \| ([^|]+) \|/gm)]
    .flatMap(m => [...m[1].matchAll(/`(\w+)`/g)].map(k => k[1]))
  const coverage = read(plan + 'integration/VERIFICATION.md').split('\n').find(l => l.startsWith('- **Coverage.**'))
  assert.deepEqual(kinds, [...coverage.matchAll(/`(\w+)`/g)].map(m => m[1]))
  for (const kind of kinds) assert(read('components/donate/PR.md').includes('`' + kind + '`'), kind)
})

test('a fresh V1 checkout leads a writer and an independent reviewer to local, instruction-only skills', () => {
  assert.match(guide, /^## Engineering skills$/m)
  assert.match(read('CLAUDE.md'), /^@AGENTS\.md/m)
  for (const text of [read('AGENTS.md'), role('code'), role('review')])
    assert(text.includes('CONTRIBUTING.md#engineering-skills'))
  for (const text of [read('CLAUDE.md'), read('AGENTS.md')])
    assert(text.includes('CONTRIBUTING.md#start-a-coordinated-task'))
  assert.match(role('review'), /Record uncertainty before reading the rationale/)
  const skills = ['aiur-ponytail', 'aiur-tdd', 'aiur-code-review', 'aiur-verify', 'aiur-typescript', 'aiur-bash', 'aiur-rust']
  assert.match(read('.agents/skills/aiur-verify/SKILL.md'), /\.\.\/\.\.\/\.\.\/components\/verify\/SKILL\.md/)
  const dir = join(root, '.agents/skills')
  const entries = readdirSync(dir, { recursive: true })
  const expected = ['LICENSE.mattpocock', join('aiur-ponytail', 'LICENSE'), ...skills,
    ...skills.map(name => join(name, 'SKILL.md'))]
  assert.deepEqual(entries.sort(), expected.sort())
  for (const name of entries) assert(!lstatSync(join(dir, name)).isSymbolicLink())
  for (const skill of skills) {
    const path = '.agents/skills/' + skill + '/SKILL.md'
    assert(guide.includes('](' + path + ')'), skill)
    const header = read(path).split('---\n')[1]
    assert.match(header, /^name: [a-z-]+\ndescription: [^\n]+\n(license: MIT\n)?$/)
    assert.equal(header.split('\n')[0], 'name: ' + skill)
  }
})

test('a static brief distinguishes owner-directed work and live donor authorization', () => {
  const brief = execFileSync(process.execPath, [join(root, 'docs/v1.mts'), '9063'], { encoding: 'utf8' })
  assert.match(brief, /Maintainer.*owner.*scope/)
  assert.match(brief, /Donor.*Donate only with a current offer/)
  assert.match(brief, /live donate:open label.*Draft fork PR only.*Human owner/)
  assert(brief.includes('CONTRIBUTING.md#engineering-skills'))
  assert(brief.includes('CONTRIBUTING.md#donate-work'))
})

test('a delegated verification routes from the original ticket to trusted skills and real evidence', () => {
  const lead = role('lead')
  assert.match(lead, /implementation ticket/i)
  assert.match(lead, /exact trusted revision, run the relevant check and replay/i)
  assert.match(role('review'), /SECURITY\.md\) everywhere/)
  assert.match(lead, /Verify delivery before acting/)
  for (const name of ['code', 'review']) {
    const brief = role(name)
    assert(brief.includes('.agents/skills/aiur-verify/SKILL.md'))
    assert.match(brief, /implementation ticket/i)
  }
  const verify = read('components/verify/SKILL.md')
  assert(verify.includes('docs/formal/'))
  assert(verify.includes('TESTING.md'))
  assert.match(cli('9252'), /V1-50-B #9252 .*Message Delivery/)
  assert.equal(cli('9252'), cli('V1-50-B'))
})

test('the donor route distinguishes a queued ticket from permission to edit', () => {
  const pickup = section('Donate work')
  for (const entry of ['AGENTS.md', 'README.md'])
    assert(read(entry).includes('CONTRIBUTING.md#donate-work'), entry)
  for (const phrase of ['node components/donate/donate.mjs next', 'No available Donate task',
    'planning', 'check NUMBER', 'shared pickup confirms', 'docs/spec/public-build-queue.md'])
    assert(pickup.includes(phrase), phrase)
  const empty = pickup.split('\n').find(line => line.startsWith('| No available Donate task |'))
  assert.match(empty, /pickup status.*planning.*pickup.*unknown/)
  assert.match(pickup, /verified project owner or collaborator/)
  assert.match(pickup, /permission.*share|share.*permission/i)
  for (const id of ['BO-29', 'BO-40'])
    assert(read(plan + 'components/' + id + '.md').includes('/v1/docs/spec/public-build-queue.md'), id)
})

test('a returning worker continues from the shared queue after a report or interruption', () => {
  const pickup = section('Donate work')
  for (const entry of ['AGENTS.md', 'CLAUDE.md'])
    assert(read(entry).includes('CONTRIBUTING.md#continue-authorized-work'), entry)
  const resume = pickup.split('### Continue authorized work\n')[1]?.split('\n### ')[0]
  assert(resume, 'returning workers need a direct route')
  assert.match(resume, /same Build Order and Build Queue/)
  assert.match(resume, /same turn/)
  assert.match(pickup, /read-only comparison can run now.*return file must wait for a confirmed claim/)
  assert.match(resume, /draft awaiting review holds its files/)
  assert.match(resume, /checkpoint.*pending request/i)
  assert.match(resume, /queue\/README\.md#every-remaining-ticket/)
  assert.match(resume, /file hold.*independent/i)
  assert.match(resume, /question.*inputs.*result/i)
  assert.match(resume, /no local record.*pending/i)
  assert.match(resume, /own request comments.*closed tickets.*no other files/i)
  assert.match(resume, /matching return.*visible.*new request/i)
  assert.match(resume, /late confirmation.*never start/i)
  assert.match(resume, /already authorized wake/i)
  assert.match(resume, /stop request.*limit/i)
  assert.doesNotMatch(pickup, /Confirm the review with the contributor first/)
  for (const prefix of ['| Shared pickup', '| No available', '| A failed check']) {
    const row = pickup.split('\n').find(line => line.startsWith(prefix))
    assert.match(row, /independent work/, prefix)
  }
})
