import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { inspectAdmission, reserveAttempt } from '@aiur/group-runner/attempt'
import { codexTurn } from '@aiur/group-runner/codex'
import { previewProfile, runProfiledTurn } from '@aiur/group-runner/profile'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { planSkills } from '@aiur/group-skills/manifest'

// Installed owners and a real reservation database. Simulated: claim ownership, both receivers, transport and clock.
// The confirming receiver shows Runner's rule only. No live client is known to attest these receipts.
const hash = text => createHash('sha256').update(text).digest('hex')
const brief = 'Independent review. Read the assigned revision only.'
const guide = 'Compare the approved behavior with this exact commit.'
const path = '.agents/skills/review/SKILL.md', ticket = 'Review PR 8 at H1'
const payload = { inputHash: hash(ticket), revision: 'H1', deadlineMs: 500, limitRef: 'offline' }
const intent = { key: 'review-8', intentDigest: hash('approved'), coordinated: { work: '42', generation: '5', child: 'review' } }
const clock = () => 100

function assignment(attempt) {
  const pins = [{ id: 'review', action: 'aiur-review', path, sha256: hash(guide), clients: ['codex'] }]
  const skills = { client: 'codex', files: new Map([[path, Buffer.from(guide)]]), grants: new Set(['review']),
    manifest: structuredClone(pins), maxBytes: 1000 }
  return {
    project: 'game', ticket, skills,
    profile: { project: 'game', revision: 'policy', checkout: 'H1', role: 'review', step: 'check', pins, requiredTools: ['read'],
      blocks: [{ origin: 'role/review', body: brief, digest: hash(brief) }],
      guides: [{ origin: 'role/review', query: '/review', operation: 'guide.review', major: 1, id: 'review' }] },
    directory: { host: 'local', installed: {}, catalog: [{ operation: 'guide.review', major: 1, guide: 'aiur-review',
      hosts: ['local'], effect: 'read', aliases: ['/review'], example: path }] },
    run: { binding: { attempt, generation: '5', route: 'local', account: 'owner', model: 'test', role: 'review' },
      step: 'check', revision: 'H1', hosted: false, progressIntervalMs: 0, optional: [], maxGuideBytes: 1000,
      tools: { required: [], permitted: ['read'] }, limits: { turns: 1, callsPerTurn: 1, deadlineMs: 500, spendCap: 'offline' } },
  }
}

// A restart keeps this record and nothing else.
function record() {
  return { saved: undefined, owner: '5', receipts: [], deliveries: [], turns: [] }
}

function journal(state) {
  return { owns: (_, generation) => generation === state.owner, transact(_, decide) {
    const { result, save } = decide(structuredClone(state.saved))
    if (save) state.saved = structuredClone(save)
    return result
  } }
}

function receiver(state, { withhold, unsupported, role = 'review', revision = 'H1', delivered = () => {} } = {}) {
  return {
    ...(unsupported && { unsupported }),
    async open() { return 'session' },
    async find() { return null },
    async restrict(session, rules) { return { ...rules, session, role, model: 'test', revision } },
    async receipts() { return structuredClone(state.receipts) },
    async deliver(session, step, { digest, body }, scope) {
      assert.equal(hash(body), digest)
      state.deliveries.push(digest)
      if (digest !== withhold) state.receipts.push({ session, step, digest, scope })
      delivered(state.deliveries.length)
      throw Error('Delivery reply lost')
    },
    async turn(_, { prompt }) {
      state.turns.push(prompt)
      throw Error('Turn reply lost')
    },
  }
}

const start = (input, state, options) => runProfiledTurn(input, receiver(state, options), journal(state), clock)

async function refuseNative(attempt, db) {
  const calls = []
  const state = record()
  const note = name => () => { calls.push(name) }
  const { provider } = codexTurn({ key: intent.key, reservations: db, sessions: journal(state), now: clock,
    access: note('access'), grant: note('grant'), start: note('start'), read: note('read'), observe: note('observe'), cancel: note('cancel') })
  const refused = async (change, unmet) => {
    const input = assignment(attempt)
    change(input)
    assert.deepEqual(previewProfile(input, clock, provider), { kind: 'unsupported', unmet })
    assert.deepEqual(await runProfiledTurn(input, provider, journal(state), clock), { kind: 'unsupported', unmet })
    assert.deepEqual([calls, state.saved], [[], undefined])
  }
  await refused(() => {}, ['receiver guides', 'receiver generation'])
  await refused(input => { delete input.run.binding.generation }, ['receiver guides'])
  await refused(input => { input.profile.blocks = [] }, ['profile'])
  await refused(input => { input.skills.files.delete(path) }, ['missingFile ' + path])
}

async function refuseChanges(attempt) {
  const none = async (change, options, expected, sent) => {
    const input = assignment(attempt), state = record()
    change(input, state)
    const { kind, unmet } = await start(input, state, options?.(input, state))
    assert.deepEqual({ kind, unmet }, { kind: 'unsupported', unmet: expected })
    assert.deepEqual([state.deliveries.length, state.turns], [sent, []])
  }
  await none(input => { input.profile.blocks = [] }, undefined, ['profile'], 0)
  await none(input => { input.skills.files.delete(path) }, undefined, ['missingFile ' + path], 0)
  await none((_, state) => { state.owner = '6' }, undefined, ['permissions'], 0)
  await none(() => {}, () => ({ revision: 'H2' }), ['checkout'], 0)
  // The claim or the guide grant changes after every body arrived.
  await none(() => {}, (_, state) => ({ delivered: n => { if (n === 2) state.owner = '6' } }), ['permissions'], 2)
  await none(() => {}, ({ skills }) => ({ delivered: n => { if (n === 2) skills.grants.clear() } }), ['permissions'], 2)
}

// Neither silence nor a false claim replaces a check at the point of use. The facts change after an accepted preview.
async function ignoreClaims(attempt) {
  for (const [unsupported, answer] of [[undefined, 'unknown'], [[], 'declared']]) {
    for (const [change, options, expected] of [
      [state => { state.owner = '6' }, {}, ['unsupported', ['permissions']]],
      [() => {}, { revision: 'H2' }, ['unsupported', ['checkout']]],
      [() => {}, { role: 'code' }, ['unsupported', ['role']]],
      [() => {}, { withhold: hash(guide) }, ['pending', undefined]],
      [() => {}, { unsupported: ['guides'] }, ['unsupported', ['receiver guides']]],
    ]) {
      const input = assignment(attempt), state = record()
      const seen = previewProfile(input, clock, receiver(state, { unsupported }))
      assert.deepEqual([seen.kind, seen.receiver, state.saved], ['preview', answer, undefined])
      change(state)
      const { kind, unmet } = await start(input, state, { unsupported, ...options })
      assert.deepEqual([kind, unmet, state.turns], [...expected, []])
    }
  }
}

async function rejectOldReceipts(attempt) {
  for (const age of [
    input => { input.run.revision = input.profile.checkout = 'H0' },
    (input, state) => { input.run.binding.generation = state.owner = '4' },
  ]) {
    const past = record(), input = assignment(attempt)
    age(input, past)
    assert.equal((await start(input, past, { revision: input.run.revision })).kind, 'uncertain')
    assert.equal(past.receipts.length, 2)
    const state = { ...record(), receipts: past.receipts }
    const result = await start(assignment(attempt), state, { withhold: hash(guide) })
    assert.deepEqual([result.kind, result.missing, state.turns], ['pending', [hash(guide)], []])
  }
}

test('a coordinated role starts only at a receiver that confirms it, and a restart reads the original turn', async t => {
  const root = mkdtempSync(join(tmpdir(), 'receiver-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'runner.sqlite')
  let attempt
  {
    using db = new DatabaseSync(file)
    attempt = reserveAttempt(intent, db).attempt
    const grant = { ...intent.coordinated, attempt, owned: true, holdsClear: true, host: true, spend: true }
    assert.deepEqual(reserveAttempt(intent, db, { attempt, payload, grant }), { attempt, admitted: true })
    await refuseNative(attempt, db)
    // The refusal used neither the admission nor the session record.
    assert.equal(inspectAdmission(intent, db, { attempt, payload }), 'admitted')
  }
  await refuseChanges(attempt)
  await ignoreClaims(attempt)
  await rejectOldReceipts(attempt)

  const input = assignment(attempt), state = record()
  const { stage } = planSkills({ ...input.skills, selected: ['aiur-review'], requireAll: true })
  const expected = [hash(brief), stage[0].sha256]
  const held = await start(input, state, { withhold: expected[1] })
  assert.deepEqual([held.kind, held.missing, state.turns], ['pending', [expected[1]], []])
  // Restart. The kept receipt is read again and only the missing guide is sent.
  assert.equal((await start(input, state)).kind, 'uncertain')
  assert.deepEqual(state.deliveries, [...expected, expected[1]])
  assert.deepEqual(state.receipts.map(row => row.digest), expected)
  assert.deepEqual(state.turns, [ticket])
  // The turn reply was lost. Another start sends nothing. A reader finds the original turn by key.
  assert.equal((await start(input, state)).kind, 'uncertain')
  assert.deepEqual([state.deliveries.length, state.turns.length], [3, 1])
  using db = new DatabaseSync(file, { readOnly: true })
  const { binding } = input.run
  const receipt = { ...payload, binding, generation: '5', session: 'session', turn: 1, disposition: 'Started', events: [] }
  const recover = patch => recoverAttempt(intent.key, 0, { reservations: db, sessions: journal(state), access: () => 'status',
    lookup: async () => ({ ...receipt, ...patch }), cancel: () => assert.fail('A read never cancels') })
  assert.deepEqual(await recover(), { attempt, disposition: 'Started', events: [] })
  for (const patch of [{ generation: '4' }, { revision: 'H2' }, { session: 'other' }, { turn: 2 }])
    assert.equal(await recover(patch), 'uncertain')
  assert.equal(state.turns.length, 1)
})
