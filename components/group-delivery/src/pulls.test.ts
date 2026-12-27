import assert from 'node:assert/strict'
import test from 'node:test'
import { measure } from './measure.ts'
import { pullFlow, type PullHistory } from './pulls.ts'

const hour = 3_600_000
type Repo = PullHistory['repositories'][number]
type Span = Repo['spans'][number]
type Event = Span['events'][number]
const allowed = () => true
const event = (pull: string, kind: Event['kind'], occurredMs: number): Event =>
  ({ pull, kind, occurredMs, source: [pull, kind, occurredMs].join('/') })
const span = (fromMs: number, untilMs: number, open: string[] = [], events: Event[] = []): Span =>
  ({ fromMs, untilMs, open, events })
const repo = (id: string, name: string, ...spans: Span[]): Repo => ({ scope: ['factory', 'P', id], name, spans })
const history = (count: number, ...repositories: Repo[]): PullHistory =>
  ({ project: 'P', untilMs: count * hour, count, repositories })
function report(input: PullHistory) {
  const value = pullFlow(input, allowed)
  assert.ok(typeof value === 'object', String(value))
  return value
}

test('Build view sees 319 PRs merged in 72 hours, scoped by repository, with 28 still open', () => {
  const untilMs = 72 * hour
  function retained(id: string, name: string, merged: number, remain: number) {
    const open = Array.from({ length: merged + remain }, (_, i) => String(i + 1))
    const events = open.slice(0, merged).map((pull, i) => event(pull, 'merged', (i % 72) * hour))
    return repo(id, name, span(0, untilMs, open, events.reverse()))
  }
  const core = retained('org/1', 'Core', 232, 20)
  const games = retained('org/2', 'Games', 87, 8)
  const input = { project: 'P', untilMs, repositories: [games, core] }
  const before = structuredClone(input)
  const flow = report(input)
  assert.deepEqual(flow.repositories, [
    { id: 'org/1', name: 'Core', merged: 232 }, { id: 'org/2', name: 'Games', merged: 87 },
  ])
  assert.equal(flow.repositories.reduce((sum, r) => sum + r.merged!, 0), 319)
  assert.deepEqual([flow.project, flow.fromMs, flow.untilMs, flow.hours.length], ['P', 0, untilMs, 72])
  assert.deepEqual(flow.hours[0], { fromMs: 0, merged: [4, 2], open: 341 })
  assert.deepEqual(flow.hours.at(-1), { fromMs: 71 * hour, merged: [3, 1], open: 28 })
  assert.deepEqual(report({ ...input, repositories: [core, games] }), flow)
  assert.deepEqual(input, before)
})

test('10 open, four new including drafts, three merged, two closed and one reopened still leaves 10', () => {
  const open = Array.from({ length: 10 }, (_, i) => String(i))
  const events: Event[] = [
    ...['A', 'B', 'C', 'D'].map(pull => ({ ...event(pull, 'opened', 0), draft: true })),
    ...['2', '3', '4'].map(pull => event(pull, 'merged', 1)),
    event('0', 'closed', 2), event('1', 'closed', 2), event('0', 'reopened', hour - 1),
  ]
  const read = (rows: Event[]) => report(history(2, repo('R', 'Core', span(0, 2 * hour, open, rows))))
  const expected = read(events)
  assert.deepEqual(expected.hours, [
    { fromMs: 0, merged: [3], open: 10 }, { fromMs: hour, merged: [0], open: 10 },
  ])
  assert.deepEqual(read([...structuredClone(events), ...events].reverse()), expected)
})

test('quiet, partial, missing and recovered hours preserve zero, null and the new opening balance', () => {
  const core = repo('a', 'Core', span(0, 4 * hour, ['42'], [event('42', 'merged', hour)]))
  const games = repo('z', 'Games',
    span(3 * hour, 4 * hour, ['42', '9'], [event('9', 'merged', 3 * hour)]),
    span(0, hour + 1, ['9'], [event('9', 'closed', 1)]))
  const result = report(history(4, games, core))
  assert.deepEqual(result.hours, [
    { fromMs: 0, merged: [0, 0], open: 1 },
    { fromMs: hour, merged: [1, null], open: null },
    { fromMs: 2 * hour, merged: [0, null], open: null },
    { fromMs: 3 * hour, merged: [0, 1], open: 1 },
  ])
  assert.deepEqual(result.repositories.map(r => r.merged), [1, null])
  const missing = report(history(1, repo('a', 'Core')))
  assert.deepEqual(missing.hours, [{ fromMs: 0, merged: [null], open: null }])
})

test('a non-aligned window includes the start and excludes the cutoff across contiguous spans', () => {
  const input = {
    project: 'P', untilMs: 2 * hour + 500, count: 2,
    repositories: [repo('r', 'Repo',
      span(0, 700, ['x', 'w'], [
        event('x', 'merged', 499), event('y', 'opened', 499), event('w', 'merged', 500),
      ]),
      span(700, 3 * hour, ['y'], [
        event('y', 'merged', 700), event('z', 'opened', hour + 500), event('z', 'merged', 2 * hour + 500),
      ]))],
  }
  const flow = report(input)
  assert.deepEqual(flow.hours, [
    { fromMs: 500, merged: [2], open: 0 },
    { fromMs: hour + 500, merged: [0], open: 1 },
  ])
  assert.equal(flow.repositories[0].merged, 2)
})

test('sort concurrent records by sequence, deduplicate original and mirrored deliveries, refuse contradictions', () => {
  const opened = { ...event('1', 'opened', 1), sequence: 1 }
  const closed = { ...event('1', 'closed', 1), sequence: 2 }
  const reopened = { ...event('1', 'reopened', 1), sequence: 3 }
  const merged = event('1', 'merged', 2)
  const input = (...events: Event[]) => history(1, repo('id', 'R', span(0, hour, [], events)))
  const good = [merged, closed, reopened, opened, { ...merged, source: 'mirror' }]
  assert.deepEqual(report(input(...good)).hours, [{ fromMs: 0, merged: [1], open: 0 }])
  for (const rows of [
    [opened, { ...closed, sequence: undefined }], [opened, { ...closed, sequence: 1 }],
    [opened, { ...closed, source: opened.source }], [opened, { ...opened, draft: true }],
    [opened, event('1', 'opened', 2)], [closed], [merged], [opened, closed, merged],
    [...good, event('1', 'reopened', 3)], [...good, event('1', 'merged', 3)],
  ]) assert.equal(pullFlow(input(...rows), allowed), 'invalid-history')
})

test('check every repository grant before reading history, and again before exposing results', () => {
  let reads = 0
  function watched(id: string): Repo {
    return {
      scope: ['factory', 'P', id],
      get name() { reads++; return id },
      get spans() { reads++; return [span(0, hour)] },
    }
  }
  const mixed = history(1, watched('a'), watched('b'))
  assert.equal(pullFlow(mixed, scope => scope[2] === 'a'), 'forbidden')
  assert.equal(pullFlow(mixed, () => { throw Error('no authority') }), 'forbidden')
  for (const scope of [['factory', 'Q', 'a'], ['product', 'P', 'a'], ['factory', 'P', 'a', 'extra']]) {
    const other = { ...repo('a', 'name'), scope } as unknown as Repo
    assert.equal(pullFlow(history(1, watched('b'), other), allowed), 'forbidden')
  }
  assert.equal(reads, 0)
  assert.equal(pullFlow(mixed, () => reads === 0), 'forbidden')
  assert.ok(reads > 0)
})

test('reject invalid time windows, overlapping coverage and inconsistent opening balances', () => {
  const only = (...parts: Span[]) => history(2, repo('r', 'R', ...parts))
  const bad = (input: PullHistory) => assert.equal(pullFlow(input, allowed), 'invalid-history')
  for (const count of [0, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER]) bad({ ...only(), count })
  for (const untilMs of [0, -1, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) bad({ ...only(), untilMs })
  bad(history(1))
  bad(history(1, repo('r', 'R'), repo('r', 'S')))
  bad(history(1, repo('r', ' ')))
  bad(only(span(0, 0)))
  bad(only(span(0, hour), span(hour - 1, 2 * hour)))
  bad(only(span(0, hour, ['1', '1'])))
  bad(only(span(0, hour, ['1']), span(hour, 2 * hour, ['2'])))
  bad(only(span(0, hour, ['1'], [event('1', 'merged', 2)]), span(hour + 1, 2 * hour, ['1'])))
  const one = event('1', 'opened', 10)
  for (const patch of [
    { source: '' }, { pull: ' ' }, { occurredMs: hour }, { occurredMs: -1 },
    { occurredMs: 2.5 }, { sequence: -1 }, { draft: 0 }, { kind: 'created' },
  ]) bad(only(span(0, hour, [], [{ ...one, ...patch } as Event])))
})

test('bound the repository-hour product and JavaScript dates before allocating or opening spans', () => {
  let reads = 0
  const repositories = Array.from({ length: 257 }, (_, i): Repo => ({
    scope: ['factory', 'P', String(i)], name: 'mirror',
    get spans() { reads++; return [] },
  }))
  const oversized = pullFlow(history(256, ...repositories), allowed)
  assert.ok(oversized === 'invalid-history')
  assert.equal(pullFlow(history(2_000_000_000, repositories[0]), () => false), 'invalid-history')
  assert.equal(pullFlow({ ...history(1, repositories[0]), untilMs: 8_640_000_000_000_001 }, allowed), 'invalid-history')
  assert.equal(reads, 0)
})

test('two pull requests for one ticket give two landings and only one final ticket merge', () => {
  const scope = ['factory', 'P', 'r'] as const
  const facts = (['created', 'intermediate', 'merged'] as const).map((kind, i) => ({
    scope, kind, subject: 'T', source: 'ticket/' + i, occurredMs: i, observedMs: i,
  }))
  const delivery = measure({
    scope, fromMs: 0, untilMs: hour, evidenceDigest: 'snapshot', facts,
    definitions: [{ id: 'delivery-speed/creation_to_final_merge', version: 1 }],
  }, allowed)
  assert.ok(typeof delivery === 'object')
  assert.equal(delivery.tickets.length, 1)
  assert.equal(delivery.tickets[0].mergeMs, 2)
  const pulls = [event('11', 'merged', 1), event('12', 'merged', 2)]
  const input = (events: Event[]) => history(1, repo('r', 'Core', span(0, hour, ['11', '12'], events)))
  assert.deepEqual(report(input(pulls)).hours, [{ fromMs: 0, merged: [2], open: 0 }])
  assert.equal(pullFlow(input([facts[2] as unknown as Event]), allowed), 'invalid-history')
})

test('an event carrying a different factory scope cannot leak through a permitted repository', () => {
  const first = event('42', 'opened', 0)
  const scoped = (project: string, id: string) => ({ ...first, scope: ['factory', project, id] as const })
  const read = (events: Event[]) => pullFlow(history(1, repo('r', 'Core', span(0, hour, [], events))), allowed)
  assert.ok(typeof read([scoped('P', 'r')]) === 'object')
  assert.equal(read([first, scoped('Q', 'r')]), 'forbidden')
  assert.equal(read([scoped('P', 'other')]), 'forbidden')
  assert.equal(pullFlow(history(1, { ...repo('r', 'R'), get scope(): Repo['scope'] {
    throw Error('unknown repository')
  } }), allowed), 'forbidden')
})
