// Read-only research with real OGM routes and fake effects. Run on a trusted disposable checkout.
import { execFileSync } from 'node:child_process'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'

const pin = 'e63156404f94ce45bbbd722527109d51371b9dcc'
if (!process.argv[2]) throw Error('Pass a clean, built OGM checkout. See OGM-PROBES.md.')
const root = resolve(process.argv[2])
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
assert.equal(git('rev-parse', 'HEAD'), pin)
assert.equal(git('status', '--porcelain'), '', 'Use an unmodified OGM checkout')
const cwd = join(root, 'services/api')

// Append one observation to a temporary sibling of each existing test, preserving the real setup.
// Vitest selects only these observations. The original files are never modified.
const probes = {
  'game-conversation': `
    let release
    const waiting = new Promise(done => { release = done })
    const calls = []
    const { post, deps } = await setup({ answer: async ({turnId}) => {
      calls.push(turnId)
      await waiting
      return { reply: 'Answer' }
    } })
    const first = post(editPath, editor, request)
    await vi.waitFor(() => expect(calls.length).toBe(1))
    const second = post(editPath, editor, request)
    try {
      await vi.waitFor(() => expect(calls.length).toBe(2))
    } finally {
      release()
    }
    const responses = await Promise.all([first, second])
    expect(responses.map(r => r.status)).toEqual([200, 200])
    const turns = deps.db.select().from(schema.gameConversationTurns).all()
    report({adapterCalls: calls.length, distinctTurnIds: new Set(calls).size,
      storedTurns: turns.length, jobs: deps.db.select().from(schema.jobs).all().length})`,

  'creator-edit': `
    const { post, create } = await setup()
    const accepted = []
    create.mockImplementation(async (_repo, issue) => {
      accepted.push(issue.body.match(/gm-creator-edit:[a-z0-9-]+/u)?.[0])
      if (accepted.length === 1) throw Error('acknowledgement lost after fake remote acceptance')
      return { number: 13, url: 'https://example.test/issues/13' }
    })
    const request = { requestId: 'edit-retry', message: 'Widen the road' }
    const first = await post(conversation, request)
    const retry = await post(conversation, request)
    expect(accepted[0]).toBeTruthy()
    report({responses: [first.status, retry.status], fakeCreates: accepted.length,
      distinctMarkers: new Set(accepted).size})`,

  'voice/transcript': `
    const { deps, request } = await setup()
    const target = { kind: 'edit', game_id: ids.game, creator_id: ids.creator,
      session_id: '29000000-0000-4000-8000-000000000001' }
    const before = deps.db.select().from(schema.jobs).all().length
    const result = await request(target, 'creator', 'What is the goal of this game?', 'edit-user-1')
    expect(result.status).toBe(200)
    report({newJobsForSpokenQuestion: deps.db.select().from(schema.jobs).all().length - before})`,

  'voice/instruct': `
    const { deps, message, request } = await setup()
    message.mockResolvedValue({ request_id: 'example', warning: 'outcome_unknown' })
    const response = await request(build, 'Move the bridge')
    const result = await response.json()
    expect(message).toHaveBeenCalledOnce()
    report({statusForUnknownReceipt: result.status,
      mirror: listSince(deps.sqlite, ids.running, 0).map(row => row.mirrorState)})`,

  'budget/aiur-usage': `
    const usageCall = vi.fn().mockRejectedValueOnce(new AiurHttpError(404, 'usage_not_found', 'missing', 'fake'))
      .mockResolvedValue(usage())
    const { base, deps } = setup({usage: usageCall})
    markTerminal({...deps, events:base.events}, 'j_1', 'done', {deferRelease: true})
    const reconciler = startUsageReconciler(deps)
    try {
      await reconciler.idle()
      const released = base.db.select().from(schema.jobs).get().releasedAt !== null
      const charge = () => netCharges(base.db.select().from(schema.budgetLedger).all())
      const initially = charge()
      base.events.emit('job.usage.changed', {jobId:'j_1'})
      await reconciler.idle()
      report({releasedAfterMissing: released, netMicroUsd: [initially, charge()], calls:usageCall.mock.calls.length})
    } finally { reconciler.stop() }`,

  'jobs/apply': `
    const { harness, SLUG } = await import('../../../builder/test/events/helpers.js')
    const { createConsumers, readCursor } = await import('../../../builder/src/events/consumer.js')
    const h = harness()
    const projection = { db: h.db, events: createAppEvents(), jobs: {byTicket: () => null} }
    h.deps.apply.record = (slug, row) => {
      if (row.seq === 2) throw Error('injected write failure')
      applyAiurEvent(projection, slug, row)
    }
    const daemon = {slug: SLUG, client:h.clientFor(SLUG)}
    const feed = createConsumers(h.deps)
    await feed.reconcile([daemon])
    const opts = h.subscriptions[0].options
    const cursors = []
    for (const seq of [1, 2, 3]) {
      opts.onRecord(event(seq, 'ticket.142.lifecycle.changed', {lifecycle:'running'}))
      opts.onPosition(seq)
      cursors.push(readCursor(h.db, SLUG))
    }
    await feed.stop()
    const restarted = createConsumers(h.deps)
    await restarted.reconcile([daemon])
    const after = h.subscriptions[1].options.after
    await restarted.stop()
    report({cursors, stored: h.db.select().from(schema.aiurEvents).all().map(r => r.seq), after})`
}

const paths = []
const id = 'ogm-observation-' + randomUUID()
try {
  for (const [name, body] of Object.entries(probes)) {
    const file = join(cwd, 'test', name)
    const source = readFileSync(file + '.test.ts', 'utf8')
    const path = file + '.' + id + '.test.ts'
    const report = 'const report = data => console.log("OGM_RESULT " + JSON.stringify([' +
      JSON.stringify(name) + ',data]))'
    writeFileSync(path, source + '\nit("' + id + '",async () => {\n' + report + '\n' + body + '\n})\n', {flag:'wx'})
    paths.push(path)
  }
  const log = execFileSync(join(root, 'node_modules/.bin/vitest'),
    ['run', '--maxWorkers=2', id, '-t', id, '--disableConsoleIntercept'],
    {cwd, encoding:'utf8', timeout:180_000, env:{...process.env, NO_COLOR:'1'}})
  const rows = log.split('\n').filter(line => line.includes('OGM_RESULT '))
    .map(line => JSON.parse(line.split('OGM_RESULT ')[1]))
  const results = Object.fromEntries(rows)
  assert.deepEqual(Object.keys(results).sort(), Object.keys(probes).sort())
  console.log(JSON.stringify({pin, observations:Object.fromEntries(Object.keys(probes)
    .map(key => [key, results[key]]))}, null, 2))
} finally {
  for (const path of paths) unlinkSync(path)
}
