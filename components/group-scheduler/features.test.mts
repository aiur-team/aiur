// Real landing measurements, ticket advice and placement. The owner exports, grants and host are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { measureLanding } from '../group-delivery/src/landing.ts'
import { decide } from '../group-tickets/src/decide.ts'
import { sampleIntake, type IntakeState } from '../group-tickets/src/intake.ts'
import { paceStart } from './src/pace.ts'
import { place, type Task } from './src/place.ts'
import { rankWork } from './src/service.ts'
import { rankHosts } from './src/targets.ts'

const minute = 60_000, day = 1440 * minute, fromMs = 2 * day + 360 * minute
const revision = 'policy-1'
const at = (t: number) => fromMs + t * minute
const keys = (n: number) => Array.from({ length: n }, (_, i) => 'PR-' + i)
const confirmed = (key: string, t: number, window: number | null) => ({ key, kind: 'landed' as const, atMs: at(t), window })
const landing = confirmed('PR-35', 205, null)

function sample(project: 'game' | 'audio', t: number, previous?: IntakeState,
  landings = [landing], allocatedMinutes = project === 'game' ? 600 : 300) {
  const scope = ['factory', project, 'repo/main'] as const
  const game = project === 'game', atMs = at(t)
  const members = keys(game ? 52 : 30).map((key, i) => ({ key: 'merged-' + key, landedMs: day + (i + 1) * 25 * minute, observedMs: 2 * day }))
  const jobs = members.map(({ key, landedMs }) => ({ run: key + '/1', job: 'check', members: [key],
    occurredMs: landedMs, observedMs: 2 * day, outcome: 'passed' as const, runnerMs: 240 * minute, queueMs: 0 }))
  const pulls = keys(game ? 36 : 2).map((key, i) => {
    const landed = game ? landings.find(e => e.key === key && e.atMs < atMs) : undefined
    const closed = game && i >= 2 && t >= 225 ? { kind: 'closed' as const, atMs: at(220) } : undefined
    return { key, openedMs: at(-15), observedMs: atMs, end: landed ?? closed }
  })
  const reading = measureLanding({ scope, revision, atMs, historyDays: 1,
    history: { scope, source: project + '/baseline', complete: true, daysMs: [day], members, jobs },
    current: { scope, source: project + '/' + t, complete: !game || t !== 195,
      fromMs: atMs - 360 * minute, untilMs: atMs, pulls, outstanding: [] },
    share: { scope, revision, atMs, allocatedMsPerHour: allocatedMinutes * minute, poolMsPerHour: 900 * minute },
  }, requested => requested.every((part, i) => part === scope[i]))
  assert.ok(typeof reading === 'object')
  if (allocatedMinutes > 0) assert.equal(reading.window, game && t === 195 ? null : game ? 13 : 7)
  // Only the first reading of the landing counts as progress.
  const progress = pulls.some(p => p.end?.kind === 'landed' && p.end.atMs >= atMs - reading.sampleMs)
  return sampleIntake(previous, { ...reading, progress, conflicts: game && t < 225 ? 15 : 0,
    baseIncident: false, oldestActionableMs: reading.oldestOpenMs })
}

test('an already checked PR lands during a CI pause, then a later landing enables a fresh start', () => {
  const events = [confirmed('PR-35', 16, 0), confirmed('PR-34', 31, 13)]
  const start = sample('game', 0)
  const zero = sample('game', 15, start, events, 0)
  const back = sample('game', 30, zero, events)
  const next = sample('game', 45, back, events)
  assert.deepEqual([start, zero, back, next].map(s => s.window), [13, 0, 13, 13])
  const grant = { key: 'first', kind: 'credit' as const, atMs: at(1), window: 13 }
  function preview(intake: IntakeState) {
    const { target, revision, atMs } = intake
    const effects = [grant, ...events].filter(e => e.atMs < atMs)
    return paceStart({ target, revision, atMs, intake, policy: 'pace', eligible: true, baseIncident: false,
      nearReady: keys(20), urgent: intake === zero, independent: intake === zero,
      history: { target, revision, atMs, fromMs, complete: true, effects } })
  }
  assert.equal(preview(start).advice, 'credit')
  assert.deepEqual([back.count, next.count], [35, 34])
  assert.equal(preview(zero).hold, true)
  assert.equal(back.gap, false)
  assert.equal(preview(back).reason, 'await a landing')
  assert.equal(preview(next).advice, 'credit')
})

const route = { gateway: 'workstation', binding: { host: 'mac', instance: 'worker', boot: 'b1' }, optionId: 'local' }

function pace(intake: IntakeState, missing = false) {
  const { target, revision, atMs } = intake
  // The owner confirms this one grant after the first preview. The next observation includes it.
  const grant = { kind: 'credit' as const, key: 'grant1', atMs: fromMs, window: 13 }
  const effects = intake.mode === 'normal' ? [] : [grant, landing].filter(effect => effect.atMs < atMs)
  return paceStart({ target, revision, atMs, intake, policy: 'pace', eligible: true, baseIncident: false,
    nearReady: keys(Math.min(13, intake.count)),
    history: missing ? undefined : { target, revision, atMs, fromMs, complete: true, effects } })
}

function candidate(intake: IntakeState, work: string, kind: 'fresh' | 'repair' | 'paused' | 'unfunded' = 'fresh'): Task {
  const repair = kind === 'repair', paused = kind === 'paused'
  const finding = { head: 'h1', base: 'b1', revision: 'review-1', actionable: true, handled: false }
  const ticket = decide({ ref: work, revision: 'ticket-1', generation: '1', scope: intake.target, atMs: intake.atMs,
    evidence: { intake, complete: true, closed: false, confirmedLaunch: repair, owner: repair ? 'self' : 'free',
      attempt: repair ? 'waiting' : 'none', granted: true, competingOffer: false, ready: true, automatic: true,
      labels: paused ? ['aiur:paused'] : [], children: [], proof: null, steps: [{ id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] }],
      prs: repair ? [{ id: 'PR-1', head: 'h1', base: 'b1', state: 'review', finding }] : [] } })
  assert.equal(ticket.intake?.mode, intake.mode)
  assert.equal(ticket.action, paused ? 'none' : repair ? 'repair' : 'start')
  const eligible = ticket.eligible === true && (ticket.action === 'repair' || !pace(intake).hold)
  return { work, initiative: intake.target, urgency: 1, order: repair ? 2 : 1, eligible,
    requires: [], routes: [{ ...route, funded: kind !== 'unfunded', fit: 'yes' }] }
}

test('a stalled target holds fresh starts while its existing repair and another project can proceed', () => {
  let game = sample('game', 0), audio = sample('audio', 0)
  assert.deepEqual([game.count, game.conflicts], [36, 15])
  assert.equal(pace(game, true).advice, 'wait')
  assert.equal(pace(game).advice, 'credit')
  assert.equal(pace(game).advice, 'credit')
  for (let t = 15; t <= 180; t += 15) {
    game = sample('game', t, game)
    audio = sample('audio', t, audio)
    assert.equal(game.mode, t === 180 ? 'stop' : 'finish')
    assert.equal(audio.mode, 'normal')
    assert.equal(pace(game).advice, 'wait')
    assert.equal(pace(audio).advice, 'free')
  }
  const initiatives = { [game.target]: { weight: 1, slotMs: '10', occupied: 0 }, [audio.target]: { weight: 1, slotMs: '20', occupied: 0 } }
  function pick(...tasks: Task[]) {
    const { atMs } = game, revision = 'queue-' + atMs
    const byWork = new Map([['game/PR-1', { kind: 'pr' as const, openedMs: at(-15) }]])
    const queue = { revision, atMs, repairs: { revision, observedMs: atMs, validUntilMs: atMs + minute, byWork } }
    const host = { ...route, budget: 'mac', slots: 1, sampleId: revision, observedMs: atMs, validUntilMs: atMs + minute, capabilities: [] }
    return place({ revision, atMs, tasks, rankHosts, offers: [host], rankWork: ready => rankWork(ready, { initiatives, queue }) })
  }
  const fresh = candidate(game, 'game/new'), fix = candidate(game, 'game/PR-1', 'repair'), music = candidate(audio, 'audio/new')
  assert.equal(pick(fresh).hold, 'none-eligible')
  assert.equal(pick(fresh, fix, music).work, fix.work)
  assert.equal(pick(fresh, music).work, music.work)
  assert.equal(pick(candidate(audio, 'paused', 'paused'), candidate(audio, 'unfunded', 'unfunded')).hold, 'none-eligible')

  game = sample('game', 195, game)
  assert.deepEqual([game.gap, game.mode], [true, 'stop'])
  assert.equal(pace(game).hold, true)
  game = sample('game', 210, game)
  assert.deepEqual([game.count, game.mode], [35, 'finish'])
  // The PR at 205 confirms progress. Its capacity was unknown, so it earns no credit.
  assert.equal(pace(game).reason, 'await a landing')
  game = sample('game', 225, game)
  assert.equal(game.mode, 'finish')
  game = sample('game', 240, game)
  assert.equal(game.mode, 'normal')
  const resumed = candidate(game, 'game/new')
  assert.equal(pick(resumed).work, resumed.work)
  assert.equal(pick(resumed, candidate(game, fix.work, 'repair')).work, fix.work)
})
