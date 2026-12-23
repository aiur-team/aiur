import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'

const research = 'docs/research/2026-12-15-aiur-v1-component-review'
const plan = research + '/implementation'
const integration = plan + '/integration'
const run = (...args) => execFileSync(process.execPath, ['--permission', '--allow-fs-read=.', ...args],
  { encoding: 'utf8', timeout: 45_000, stdio: 'pipe' })

for (const [script, ...args] of [
  ['docs/v1.mts', '--check'],
  ['docs/research/2026-12-17-reuse-options/report.mts', '--test'],
  ['docs/research/2026-12-17-reuse-options/registry.mts'],
  [plan + '/tools/pack.mts'],
  [plan + '/tools/receipt.mts'],
  [plan + '/tools/scope.mts', '--test'],
  [plan + '/tools/proof.mts', '--test'],
  [integration + '/check.mts', '--plan'],
  ...['uses.mts', 'surfaces.mts', 'meter.mts', 'batch-check.mts', 'queue-comparison.mts', 'queue-window.mts', 'gateway-replay.mts', 'methods.mts', 'wait-orders.mjs']
    .map(file => [integration + '/' + file])
]) {
  test([script, ...args].join(' '), () => run(script, ...args))
}

test('embedded benchmark links open from both GitHub and the public guide', () => {
  const text = readFileSync(research + '/BENCHMARK.md', 'utf8')
  const repo = 'https://github.com/aiur-team/aiur/blob/v1/'
  for (const [,url] of text.matchAll(/\]\(([^\s)]+)\)/g)) {
    assert.match(url, /^(?:https:\/\/|#)/, 'Relative to the wrong directory when embedded · ' + url)
    if (url.startsWith(repo)) assert.ok(existsSync(url.slice(repo.length).split('#')[0]), url)
  }
})

test('the A/B/C/D lookup can only print the dormant plan', () => {
  const doc = readFileSync(research + '/benchmark/ABCD.md', 'utf8')
  assert.equal(run('docs/v1.mts', 'abcd').trim(), doc.trim())
  for (const line of ['no runs approved', 'Require owner sign-off', 'A · Direct agent',
    'B · Aiur V1', 'C · gstack', 'D · Gas City', 'One assignment per arm']) {
    assert.ok(doc.includes(line), line)
  }
  assert.throws(() => run('docs/v1.mts', 'abcd', '--run'), /Choose one component/)
})

test('only the matching briefs carry the new trust checks and review stays independent', () => {
  const lookup = run('docs/v1.mts', 'harness')
  assert.match(lookup, /Decide while it can change the plan/)
  assert.throws(() => run('docs/v1.mts', 'harness', '--run'), /Choose one component/)
  assert.doesNotMatch(run('docs/v1.mts', '9061'), /Trust boundary ·/)
  assert.match(run('docs/v1.mts', '9062'), /inherited remote writer/)
  assert.match(run('docs/v1.mts', '9117'), /never grants permission to release/)
  assert.match(run('docs/v1.mts', '9211'), /role as advice alongside the explicit assignment/)
  assert.match(run('docs/v1.mts', '9148'), /Keep medium\. Change the minimum to high and require a hold/)
  assert.match(run('docs/v1.mts', '9093'), /Propose one repair for the eligible writer\. Ignore stale notices/)
  assert.match(run('docs/v1.mts', 'role', 'review'), /inherited writer history as self-review/)
})

test('the pilot opens by issue or plan ID and uses the V1 package root', () => {
  const brief = run('docs/v1.mts', '9061')
  assert.equal(brief, run('docs/v1.mts', 'V1-01-A'))
  assert.match(brief, /Only components\/group-runner\/src\/attempt\.ts /)
  assert.match(brief, /BO-01\.md#v1-01-a/)
  assert.match(brief, /one simulated admission\. Count zero provider launches even when one caller wins\. No package build/)
})

test('a native result can settle research without replacing the approved package or starting a second build', () => {
  const delivery = run('docs/v1.mts', '9064')
  const priorOwner = run('docs/v1.mts', '9116')
  for (const brief of [delivery, priorOwner]) {
    assert.match(brief, /Use existing evidence for the direct comparison\. Build only the approved path\./)
    assert.match(brief, /Experiments require separate owner sign-off/)
  }
  assert.match(priorOwner, /Check prior work/)
  for (const text of [delivery, readFileSync(plan + '/components/BO-01.md', 'utf8')]) {
    assert.doesNotMatch(text, /record proof and stop/)
    assert.match(text, /native example can settle an investigation if it proves the requested behavior and failure case/)
    assert.match(text, /verify the approved Aiur package from a clean consumer/)
  }
})

test('a short owner review distinguishes a source unit from a consumer test', () => {
  const review = key => run('docs/v1.mts', 'review', key)
  const reserve = review('9061')
  assert.equal(reserve, review('V1-01-A'))
  for (const value of ['BO-01.md#v1-01-a', 'attempt.test.ts', 'zero launches',
    'launch/SURFACES.md', 'guide/01-13.md#bo-01', 'REGISTRY.md#bo-01']) {
    assert.ok(reserve.includes(value), value)
  }
  const host = review('#9119')
  assert.match(host, /BO-15\.md#v1-15-d/)
  assert.match(host, /request-host\.test\.ts → resumeReview\nNo extra file/)
  assert.doesNotMatch(host, /Optional test/)
})

test('the ticket specification keeps pauses and blockers separate across machines', () => {
  const spec = readFileSync(plan + '/components/BO-09.md', 'utf8')
  const operation = spec.split('## Interfaces\n')[1].split('```')[1]
  for (const field of ['scope:', 'atMs:', 'phase:', 'pauses:', 'blockers:', 'coverage:', 'eligible:']) {
    assert.ok(operation.includes(field), 'Missing decision evidence ' + field)
  }
  const rules = JSON.parse(readFileSync(research + '/library/src/catalog.json')).authority
  assert.doesNotMatch(rules.find(entry => entry.key === 'ticket').rule, /one reason|single reason/i)
})

test('shuffling a saved plan cannot change any prerequisite path', async () => {
  const { graph, planPaths } = await import('../' + plan + '/tools/graph.mts')
  const reversed = graph.tickets.toReversed().map(t => ({...t, depends_on:t.depends_on.toReversed()}))
  assert.deepEqual(planPaths(reversed, graph.capstone), planPaths(graph.tickets, graph.capstone))
  const tie = [{id:'Z',depends_on:['B','A']}, {id:'B',depends_on:[]}, {id:'A',depends_on:[]}]
  assert.deepEqual(planPaths(tie,'Z').get('Z'), ['A','Z'])
  assert.throws(() => planPaths([{id:'Z',depends_on:['Z']}],'Z'), /cyclic/)
})

test('reviewed names preserve the filed titles, slugs and ticket links', async () => {
  const { displayName } = await import('../' + plan + '/tools/presentation.mjs')
  const { tickets } = JSON.parse(readFileSync(research + '/plan.json'))
  const { tickets: filings } = JSON.parse(readFileSync(plan + '/graph.json'))
  const changes = [
    ['BO-06', 'Branch Health', 'Main Branch Health', 'main-branch-health'],
    ['BO-10', 'PR Check', 'PR Evidence Check', 'pr-evidence-check'],
    ['BO-17', 'Repo Events', 'Repository Events', 'repository-mirror'],
    ['BO-24', 'Model Registry', 'Provider Selection', 'group-providers'],
    ['BO-58', 'Build UI', 'Build Activity Board', 'build-activity-board'],
    ['BO-60', 'Chat', 'Conversation Widget', 'conversation-widget'],
    ['BO-74', 'Voice Adapters', 'ElevenLabs Adapter', 'elevenlabs-adapter']
  ]
  assert.deepEqual(tickets.filter(t => displayName(t) !== t.title).map(t => t.id).sort(), changes.map(([id]) => id))
  assert.equal(new Set(tickets.map(displayName)).size, 78)
  const index = readFileSync(plan + '/README.md', 'utf8')
  const html = readFileSync(plan + '/review.html', 'utf8')
  for (const [id, name, filed, slug] of changes) {
    const t = tickets.find(t => t.id === id)
    assert.deepEqual([displayName(t), t.title, t.component], [name, filed, slug])
    const label = id + ' · ' + name
    const spec = readFileSync(plan + '/components/' + id + '.md', 'utf8')
    assert(spec.startsWith('# ' + label + '\n') && spec.includes('Filed as ' + filed), id)
    assert(index.includes('[' + label + '](components/' + id + '.md)'), id)
    assert(run('docs/v1.mts', 'review', id).startsWith(label), id)
    const unit = filings.find(r => r.component === id)
    assert(unit.title.startsWith(filed + ' — '), id)
    const row = html.split('<li id="' + unit.id + '"')[1].split('</li>')[0]
    assert(row.includes(label) && row.includes(unit.title) && row.includes('/issues/' + unit.tracker), id)
  }
})

test('planned provider labels describe only the requested operation', async () => {
  const { plannedProviders } = await import('../' + plan + '/tools/providers.mjs')
  const { tickets } = JSON.parse(readFileSync(research + '/plan.json'))
  for (const {id} of tickets) {
    const providers = plannedProviders(id) ?? []
    const spec = readFileSync(plan + '/components/' + id + '.md', 'utf8')
    assert.equal(spec.includes('**Planned providers**'), providers.length > 0, id)
    assert.equal(new Set(providers.map(p => p.mark)).size, providers.length, id)
    for (const {mark, name, use} of providers) {
      assert.match(mark, /^[a-z]+$/)
      assert(name && use && spec.includes('**' + name + '** — ' + use), id)
    }
  }
  const names = id => plannedProviders(id)?.map(p => p.name)
  assert.deepEqual(names('BO-01'), names('BO-24'))
  assert(names('BO-01').includes('OpenRouter'))
  for (const id of ['BO-72', 'BO-73']) assert.deepEqual(names(id), ['ElevenLabs'])
  assert.deepEqual(names('BO-75'), ['ElevenLabs', 'OpenAI'])
  assert.equal(names('BO-60'), undefined, 'Chat does not own a voice provider')
})

test('device handoff preserves scope and leaves alert presentation to the OS', async () => {
  const {beforeDevices, beforeCloud, linked} = await import('../' + plan + '/tools/receipt.mts')
  const edited = beforeCloud.filter((row,i) => row.body !== beforeDevices[i].body)
  assert.deepEqual(edited.map(t => t.number).sort(), [9305,9306,9307,9318,9319,9320,9321,9322,9323])
  for (const row of edited) {
    const old = beforeDevices.find(t => t.number === row.number)
    assert.deepEqual(linked.find(t => t.number === row.number),row)
    assert.deepEqual({...row,body:old.body},old)
    const scope = body => body.match(/\]\(https?:[^)]+|components\/[^`\s]+/g)
    assert.deepEqual(scope(row.body),scope(old.body))
    if (row.number >= 9318) {
      assert.match(row.body,/Deferred indefinitely until the user explicitly requests this app/)
    } else {
      assert.match(row.body,/Leave quiet hours and sound to the device/)
      assert.doesNotMatch(row.body,/skip quiet|skip unknown|override.*quiet hours|one muted device/)
    }
  }
  const spec = readFileSync(plan + '/components/BO-66.md','utf8')
  assert.doesNotMatch(spec, /quiet_hours|quiet:boolean|bypass:boolean/)
  assert(spec.includes("current:'open'|'closed'|'superseded'|'unknown'"))
})

test('review titles and prerequisites lead to the current specification', () => {
  const { tickets } = JSON.parse(readFileSync(plan + '/graph.json'))
  const html = readFileSync(plan + '/review.html', 'utf8')
  const targets = new Map(tickets.map(t => [t.id, t.component + '.md#' + t.id.toLowerCase()]))
  for (const ticket of tickets) {
    const spec = readFileSync(plan + '/components/' + ticket.component + '.md', 'utf8')
    const section = spec.split('\n### ' + ticket.id + '\n')[1]?.split('\n### ')[0]
    assert.ok(section, ticket.id)
    assert.ok(html.includes('<h3><a href="components/' + targets.get(ticket.id) + '">'), ticket.id)
    for (const id of ticket.depends_on) {
      assert.ok(section.includes('[' + id + '](' + targets.get(id) + ')'), ticket.id + ' needs ' + id)
    }
  }
})

test('local document links work without a legacy checkout', () => {
  const files = readdirSync('docs', { recursive: true }).filter(f => f.endsWith('.md')).map(f => join('docs', f))
  for (const file of ['README.md', 'AGENTS.md', 'V1.md', ...files]) {
    const text = readFileSync(file, 'utf8')
    for (const [,path] of text.matchAll(/(?:\]\(|^\[[^\]\n]+\]:\s+)([^\s)#]+)/gm)) {
      if (/^<?https?:\/\//.test(path)) continue
      const target = join(dirname(file), decodeURIComponent(path))
      assert(!target.startsWith('..') && existsSync(target), file + ' links to ' + path)
    }
  }
})

test('All 78 feature summaries come from the reviewed component, separate from its example', () => {
  const summaries = new Set()
  for (const file of readdirSync(plan + '/sources')) {
    for (const { id, presentation } of JSON.parse(readFileSync(plan + '/sources/' + file))) {
      const summary = presentation?.summary
      assert.ok(summary, id + ' has no reviewed summary')
      assert.ok(summary.endsWith('.') && !/[.?!]\s+[A-Z]/.test(summary), id + ' needs a single sentence')
      const spec = readFileSync(plan + '/components/' + id + '.md', 'utf8')
      assert.ok(spec.includes('## Outcome\n\n' + summary + ' '), id)
      summaries.add(summary)
    }
  }
  assert.equal(summaries.size, 78)
})
