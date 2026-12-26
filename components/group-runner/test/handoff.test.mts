// A direct caller supplies the task, binding, skill catalog, pins and grants.
// The store and provider are local fixtures. Only the inbox reaches the simulated reader.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { findGuide } from '../../group-discovery/catalog.ts'
import { planSkills } from '../../group-skills/manifest.ts'
import { openSession, type Guide, type Provider, type Run, type Saved, type Store } from '../src/session.ts'

const root = new URL('../../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root))
const sha = (body: string | Buffer) => createHash('sha256').update(body).digest('hex')
const packet = (...args: string[]) => execFileSync(process.execPath, ['docs/v1.mts', ...args], { cwd: root, encoding: 'utf8' })

function selectVerify() {
  const path = '.agents/skills/aiur-verify/SKILL.md', child = 'components/verify/SKILL.md'
  const catalog = [{ operation: 'guide.verify', major: 1, hosts: ['local'], effect: 'read' as const,
    guide: 'aiur-verify', aliases: ['/aiur-verify'], example: path }]
  const found = findGuide({ catalog, host: 'local', query: '/aiur-verify' })
  assert.ok(Array.isArray(found) && found.length === 1 && found[0].availability === 'available')
  const files = new Map([[path, read(path)], [child, read(child)]])
  const reference = { id: 'verify-text', sha256: sha(files.get(child)!) }
  const manifest = [
    { id: 'aiur-verify', action: 'aiur-verify', path, sha256: sha(files.get(path)!), clients: ['local'], required: [reference] },
    { ...reference, path: child, clients: ['local'] },
  ]
  const input = { client: 'local', manifest, files, selected: [found[0].guide], maxBytes: 16_384 }
  assert.equal(planSkills({ ...input, grants: new Set(['aiur-verify']) }).error, 'missingGrant')
  const plan = planSkills({ ...input, grants: new Set(['aiur-verify', 'verify-text']) })
  assert.ok(plan.stage)
  assert.deepEqual(plan.stage.map(item => item.path), [path, child])
  return plan.stage.map(item => ({ body: files.get(item.path)!.toString(), digest: item.sha256 }))
}

function identifyTask(inbox: string[]) {
  const text = inbox.join('\n')
  const role = text.match(/^## (\w+)$/m)?.[1]
  const issue = text.match(/^# (V1-\S+) #(\d+)/m)
  const followUp = text.match(/^Follow-up #(\d+)/m)?.[1]
  const checker = inbox.find(body => /^name: aiur-verify$/m.test(body) && body.includes('node components/verify/tools/check.mts'))
  const command = checker?.match(/node components\/verify\/tools\/check\.mts/)?.[0]
  return [role, issue?.[1], followUp, command && issue ? command + ' ' + issue[2] : 'missing guide'].join(' / ')
}

function handoff(guides: Guide[]) {
  const revision = 'fixture-v1'
  const assignment = 'Follow-up #9593. Base and target ' + revision + '. Read only. Return the packet and verification command to the lead.'
  const required = [packet('role', 'code'), packet('9062'), assignment].map(body => ({ body, digest: sha(body) }))
  assert.match(required[0].body, /aiur-verify/)
  required.push(...guides)
  const run: Run = {
    binding: { attempt: 'one', route: 'local', account: 'fixture', model: 'reader', role: 'code' },
    revision, step: 'handoff', hosted: false, progressIntervalMs: 0, required, optional: [], maxGuideBytes: 32_768,
    tools: { required: ['read'], permitted: ['read'] },
    limits: { turns: 1, callsPerTurn: 1, deadlineMs: 1000, spendCap: '0 USD' },
  }
  let saved: Saved | undefined
  const store: Store = { transact(_, decide) {
    const { result, save } = decide(saved)
    if (save) saved = save
    return result
  } }
  const receipts: { session: string, step: string, digest: string }[] = []
  const inbox: string[] = [], sent: string[] = []
  const state = { starts: 0, turns: 0, hold: '' }
  const provider: Provider = {
    async open() { state.starts++; return 's' },
    async find() { return null },
    async restrict(session) { return { session, role: 'code', model: 'reader', revision, tools: ['read'], callsPerTurn: 1 } },
    async receipts() { return receipts },
    async deliver(session, step, { body }) {
      const digest = sha(body)
      sent.push(digest)
      if (digest === state.hold) return
      inbox.push(body)
      receipts.push({ session, step, digest })
    },
    async turn() { state.turns++; return { output: identifyTask(inbox) } },
  }
  const open = () => openSession(run, provider, store, () => 0)
  return { open, required, state, receipts, inbox, sent, delivered: () => saved?.delivered }
}

test('a reference in the code role does not by itself deliver Verify', async () => {
  const f = handoff([])
  assert.equal((await f.open()).kind, 'ready')
  assert.equal(identifyTask(f.inbox), 'code / V1-01-B / 9593 / missing guide')
  assert.deepEqual([f.inbox.length, f.state.turns], [3, 0])
})

test('the code worker identifies the original packet after Runner retries only the unconfirmed Verify guide', async () => {
  const guides = selectVerify()
  const f = handoff(guides)
  f.state.hold = guides[1].digest
  f.receipts.push({ session: 's', step: 'previous', digest: f.state.hold })
  assert.deepEqual(await f.open(), { kind: 'pending', session: 's', missing: [f.state.hold] })
  assert.deepEqual([f.state.starts, f.state.turns, f.delivered()], [1, 0, []])
  assert.match(identifyTask(f.inbox), /missing guide$/)
  f.state.hold = ''
  const session = await f.open()
  assert.ok(session.kind === 'ready')
  const digests = f.required.map(item => item.digest)
  assert.deepEqual(f.sent, [...digests, guides[1].digest])
  assert.deepEqual(f.delivered(), digests)
  assert.deepEqual(f.inbox, f.required.map(item => item.body))
  assert.deepEqual(await session.turn('Report the assignment.'), {
    kind: 'done', output: 'code / V1-01-B / 9593 / node components/verify/tools/check.mts 9062',
  })
  assert.deepEqual([f.state.starts, f.state.turns], [1, 1])
})
