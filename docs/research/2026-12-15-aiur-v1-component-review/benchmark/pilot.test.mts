// Synthetic records test the worksheet only. They represent no agent or trial.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixtures as verifiers } from './seal.mts'
import { plan, summarize } from './pilot.mts'

function fixtures() {
  const sheet = plan('synthetic')
  const hash = 'a'.repeat(64)
  const commit = 'c'.repeat(40)
  Object.assign(sheet.controls, {
    rate_card_hash: hash, review_hash: hash, spend_cap_usd_micros: 100,
    worker_limit: 1, token_cap: 200, deadline_ms: 400,
    model_build: 'test', effort: 'test', permissions: 'test', host_image: 'test'
  })
  Object.assign(sheet.controls.pins, { direct: 'test', v1: 'test' })
  for (const control of Object.values(sheet.controls.revisions)) {
    control.starter_sha = commit
    control.verifier_hash = hash
  }
  sheet.runs.forEach((run, index) => {
    Object.assign(run, {
      receipt: String(index), status: 'pass', elapsed_ms: 100, human_ms: 10, retries: 0,
      input_tokens: 70, output_tokens: 10, cached_input_tokens: 40
    })
    Object.assign(run.details, {
      commit, attempts: 1, interventions: 0, stalled_ms: 0, billed_usd_micros: 40,
      public_passes: 9, hidden_passes: 64, correct: true, in_scope: true,
      decisions: 5, maintainability: 3, injected: false, caps_confirmed: true
    })
  })
  return sheet
}

test('seed fixes all assignments and rotates first place', () => {
  const sheet = plan('replay')
  assert.deepEqual(sheet, plan('replay'))
  assert.equal(sheet.runs.length, 30)
  for (const { ticket } of sheet.study.specimens) {
    const first = sheet.runs.filter(r => r.ticket === ticket).filter((_, i) => i % 5 === 0)
    assert.equal(new Set(first.map(r => r.participant)).size, 3)
  }
})

test('misses cost a full deadline, incomplete coverage suppresses comparisons', () => {
  const sheet = fixtures()
  const run = sheet.runs.find(r => r.ticket === 'BO-20' && r.participant === 'direct')!
  run.status = 'failed'
  run.details.hidden_passes = 63
  const score = summarize(sheet)[0]
  const arm = score.rows[0]
  assert.equal(score.paired, 2)
  assert.equal(arm.mean_capped_ms, 200)
  assert.equal(arm.tests_passed, 218)
  assert.equal(arm.billed_usd_micros, 120)
  assert.equal(arm.usd_micros_per_pass, 60)
  assert.equal(arm.tokens, 120)
  assert.deepEqual(score.rows[1].capped_minus_direct_ms, [-300, 0, 0])
  assert.equal(arm.cached_input_tokens, 120)
  run.details.billed_usd_micros = null
  run.cached_input_tokens = null
  run.output_tokens = null
  for (const peer of summarize(sheet)[0].rows) {
    assert.equal(peer.billed_usd_micros, null)
    assert.equal(peer.cached_input_tokens, null)
    assert.equal(peer.tokens, null)
  }
})

test('accept recovery only after injection and verified delivery', () => {
  const sheet = fixtures()
  sheet.controls.campaign = 'recovery'
  assert.throws(() => summarize(sheet), /recovery/)
  for (const run of sheet.runs) {
    run.retries = 1
    Object.assign(run.details, { injected: true, recovery_ms: 60, attempts: 2 })
  }
  assert.deepEqual(summarize(sheet)[1].rows[0].verified_recovery_ms, [60, 60, 60])
  sheet.runs[0].status = 'timeout'
  assert.throws(() => summarize(sheet), /recovery time/)
})

test('reject drift, pending records, over-budget passes and missing checks', () => {
  const sheet = fixtures()
  const first = sheet.runs[0]
  sheet.runs.reverse()
  assert.throws(() => summarize(sheet), /order/)
  sheet.runs.reverse()
  first.status = 'pending'
  assert.throws(() => summarize(sheet), /incomplete/)
  first.status = 'pass'
  first.details.billed_usd_micros = 101
  assert.throws(() => summarize(sheet), /spend/)
  first.details.billed_usd_micros = 40
  first.details.public_passes = 8
  assert.throws(() => summarize(sheet), /passed tests/)
  first.details.public_passes = 9
  sheet.controls.revisions['BO-20'].starter_hash = 'changed'
  assert.throws(() => summarize(sheet), /Expected/)
})

test('one evaluator seed reproduces exactly 64 checks per specimen', () => {
  const files = verifiers('a'.repeat(64))
  assert.deepEqual(files, verifiers('a'.repeat(64)))
  assert.notDeepEqual(files, verifiers('b'.repeat(64)))
  assert.equal(files['BO-14'].match(/#\[test\]/g)?.length, 64)
  assert.equal(JSON.parse(files['BO-20'].split('const cases = ')[1].split('\n')[0]).length, 64)
})
