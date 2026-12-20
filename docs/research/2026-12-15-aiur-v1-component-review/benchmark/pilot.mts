// Offline only. The original analyzer owns assignment, matching and token rules.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { analyze, worksheet } from '../library/dist/factory-trial.js'

const sha = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
const whole = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0
const blank = JSON.parse(readFileSync(new URL('../trial.json', import.meta.url), 'utf8'))
const unmeasured = null as number | null

type Specimen = { ticket: string, spec: string }
type Assignment = {
  ticket: string, participant: string, round: number, status: string,
  receipt: string, elapsed_ms: number | null, retries: number | null,
  input_tokens: number | null, output_tokens: number | null,
  cached_input_tokens: number | null, human_ms: number | null
}
const key = (r: Assignment) => [r.ticket, r.round, r.participant].join('/')

function specimen({ ticket, spec }: Specimen) {
  const dir = new URL('./' + ticket + '/', import.meta.url)
  const contents = readFileSync(new URL('SPEC.md', dir), 'utf8')
  assert.equal(contents.split('\n\n')[1], spec, ticket + ' differs from trial.json')
  const files = readdirSync(dir).sort().map(name => [name, sha(readFileSync(new URL(name, dir)))])
  return { spec_hash: sha(contents), starter_hash: sha(JSON.stringify(files)), starter_sha: '', verifier_hash: '' }
}

export function plan(seed: string) {
  assert.match(seed, /^[a-z0-9_-]{1,80}$/i, 'Supply a short seed')
  const template = worksheet()
  assert.deepEqual(blank, template, 'Rebuild the library or reconcile worksheet drift')
  const revisions: Record<string, ReturnType<typeof specimen>> = Object.fromEntries(blank.study.specimens.map((task: Specimen) =>
    [task.ticket, specimen(task)]))
  const group = (r: Assignment) => sha([seed, r.ticket, r.participant].join('/'))
  const runs = []
  for (let round = 1; round <= blank.study.repeats; round++) {
    for (const { ticket } of blank.study.specimens) {
      const block: Assignment[] = blank.runs.filter((r: Assignment) => r.ticket === ticket && r.round === round)
      block.sort((a, b) => group(a) < group(b) ? -1 : group(a) > group(b) ? 1 : 0)
      const shift = (round - 1) % block.length
      for (const row of [...block.slice(shift), ...block.slice(0, shift)]) {
        runs.push({ ...row, details: {
          commit: '', attempts: unmeasured, interventions: unmeasured, stalled_ms: unmeasured,
          billed_usd_micros: unmeasured, public_passes: unmeasured, hidden_passes: unmeasured,
          correct: null as boolean | null, in_scope: null as boolean | null,
          decisions: unmeasured, maintainability: unmeasured, injected: null as boolean | null,
          recovery_ms: unmeasured, caps_confirmed: null as boolean | null
        } })
      }
    }
  }
  return {
    format: template.format, study: template.study, runs,
    controls: { ...template.controls, seed, revisions, spend_cap_usd_micros: unmeasured,
      token_cap: unmeasured, deadline_ms: unmeasured, worker_limit: unmeasured,
      campaign: 'ordinary', rate_card_hash: '', review_hash: '' }
  }
}

type Sheet = ReturnType<typeof plan>
type Run = Sheet['runs'][number]

function validate(row: Run, controls: Sheet['controls']) {
  const d = row.details
  const check = (test: boolean, name: string) => assert(test, key(row) + ' invalid ' + name)
  for (const [field, n] of Object.entries({
    attempts: d.attempts, interventions: d.interventions, stalled_ms: d.stalled_ms,
    public_passes: d.public_passes, hidden_passes: d.hidden_passes
  })) check(whole(n), field)
  check(row.retries === Math.max(0, d.attempts! - 1), 'attempts vs retries')
  check(d.stalled_ms! <= row.elapsed_ms!, 'stall duration')
  check(d.public_passes! <= 9 && d.hidden_passes! <= 64, 'test count')
  check(d.billed_usd_micros === null || whole(d.billed_usd_micros), 'total cost')
  check(d.decisions === null || whole(d.decisions), 'decisions')
  check(d.maintainability === null || (whole(d.maintainability) && d.maintainability <= 4), 'review')
  check(typeof d.injected === 'boolean' && (controls.campaign === 'recovery' || !d.injected), 'fault')
  check(d.recovery_ms === null || (d.injected === true && whole(d.recovery_ms) &&
    d.recovery_ms <= row.elapsed_ms! && row.status === 'pass'), 'recovery time')
  if (row.status !== 'pass') return
  check(/^[0-9a-f]{40}$/.test(d.commit) && d.attempts! > 0 && d.attempts! <= 2, 'verified commit or attempts')
  check(d.public_passes === 9 && d.hidden_passes === 64, 'passed tests')
  check(d.correct === true && d.in_scope === true && d.maintainability !== null &&
    d.decisions !== null, 'blind assessment')
  check(d.caps_confirmed === true && (d.billed_usd_micros === null ||
    d.billed_usd_micros <= controls.spend_cap_usd_micros!), 'spend or limits')
  if (controls.campaign === 'recovery') check(d.injected === true && d.recovery_ms !== null && d.attempts === 2, 'recovery')
}

export function summarize(input: Sheet) {
  const { controls, runs } = input
  const original = plan(controls.seed)
  assert.deepEqual(input.study, original.study)
  assert.deepEqual(runs.map(key), original.runs.map(key), 'Assignment order changed')
  assert(['ordinary', 'recovery'].includes(controls.campaign))
  assert(whole(controls.spend_cap_usd_micros) && controls.spend_cap_usd_micros > 0)
  assert.equal(controls.worker_limit, 1)
  for (const id of ['gstack', 'symphony', 'gastown']) {
    assert.equal(controls.pins[id], original.controls.pins[id], 'External source pin changed')
  }
  for (const hash of [controls.rate_card_hash, controls.review_hash]) assert.match(hash, /^[0-9a-f]{64}$/)
  for (const { ticket } of input.study.specimens) {
    const expected = original.controls.revisions[ticket]
    const actual = controls.revisions[ticket]
    assert.equal(actual.spec_hash, expected.spec_hash)
    assert.equal(actual.starter_hash, expected.starter_hash)
    assert.match(actual.starter_sha, /^[0-9a-f]{40}$/)
    assert.match(actual.verifier_hash, /^[0-9a-f]{64}$/)
  }
  const scores = analyze(input)
  for (const row of runs) {
    assert.notEqual(row.status, 'pending', 'Keep incomplete blocks in the worksheet, defer totals')
    validate(row, controls)
  }
  return scores.map(score => {
    const cohort = runs.filter(r => r.ticket === score.ticket)
    const priced = cohort.every(r => r.details.billed_usd_micros !== null)
    const cached = cohort.every(r => r.cached_input_tokens !== null)
    const capped = (r: Run) => r.status === 'pass' ? r.elapsed_ms! : controls.deadline_ms!
    const direct = new Map(cohort.filter(r => r.participant === 'direct').map(r => [r.round, capped(r)]))
    return { ...score, priced, cached, rows: score.rows.map((base, i) => {
      const samples = cohort.filter(r => r.participant === input.study.participants[i].id)
      const sum = (measure: (row: Run) => number) => samples.reduce((total, r) => total + measure(r), 0)
      const tests = sum(r => r.details.public_passes! + r.details.hidden_passes!)
      const billed = priced ? sum(r => r.details.billed_usd_micros!) : null
      return {
        ...base,
        attempts: sum(r => r.details.attempts!), interventions: sum(r => r.details.interventions!),
        stalled_ms: sum(r => r.details.stalled_ms!),
        mean_capped_ms: sum(capped) / samples.length,
        capped_minus_direct_ms: samples.map(r => capped(r) - direct.get(r.round)!),
        input_tokens: score.metered ? sum(r => r.input_tokens!) : null,
        output_tokens: score.metered ? sum(r => r.output_tokens!) : null,
        cached_input_tokens: cached ? sum(r => r.cached_input_tokens!) : null,
        tests_passed: tests, test_pass_rate: tests / (samples.length * 73),
        tests_expected: samples.length * 73,
        billed_usd_micros: billed,
        usd_micros_per_pass: billed !== null && base.passes ? billed / base.passes : null,
        verified_recovery_ms: samples.filter(r => r.details.recovery_ms !== null).map(r => r.details.recovery_ms),
        faults: sum(r => Number(r.details.injected)),
        verified_reviews: samples.filter(r => r.status === 'pass').map(({ round, details }) =>
          ({ round, decisions: details.decisions, maintainability: details.maintainability }))
      }
    }) }
  })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , command, arg] = process.argv
  assert(arg && (command === 'plan' || command === 'score'), 'Use plan SEED or score FILE')
  const answer = command === 'plan' ? plan(arg) : summarize(JSON.parse(readFileSync(arg, 'utf8')))
  console.log(JSON.stringify(answer, null, 2))
}
