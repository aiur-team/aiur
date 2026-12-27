import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { activity } from './activity.mts'

const cutoff = '2026-12-27T07:05:00Z'
const start = '2026-12-24T07:05:00Z'
const secondHour = '2026-12-24T08:05:00Z'
const earlier = '2026-12-23T10:00:00Z'
const last = '2026-12-27T07:04:59Z'
const at = (__typename: string, createdAt: string) => ({ __typename, createdAt })

function pull(number: number, createdAt = earlier, events: ReturnType<typeof at>[] = []) {
  return {
    number, baseRefName: 'v1', createdAt, state: 'OPEN', mergedAt: null, closedAt: null,
    timelineItems: { pageInfo: { hasNextPage: false }, nodes: events },
  }
}

function merged(number: number, mergedAt: string, reported = mergedAt) {
  return {
    ...pull(number, earlier, [at('MergedEvent', reported), at('ClosedEvent', reported)]),
    state: 'MERGED', mergedAt, closedAt: mergedAt,
  }
}

function page(nodes: unknown[], totalCount = nodes.length, hasNextPage = false, endCursor = 'last') {
  return { data: { repository: {
    nameWithOwner: 'aiur-team/aiur', isPrivate: false,
    pullRequests: { totalCount, pageInfo: { hasNextPage, endCursor }, nodes },
  } } }
}

test('each hour includes prior open work and counts a merge once at mergedAt even across a boundary', () => {
  const one = merged(1, '2026-12-24T08:04:59Z', secondHour)
  const two = merged(2, cutoff)
  two.timelineItems.nodes.unshift(at('ClosedEvent', earlier), at('ReopenedEvent', start))
  const three = pull(3, earlier, [at('ClosedEvent', secondHour), at('ReopenedEvent', last)])
  const four = { ...merged(4, secondHour), createdAt: secondHour }
  const pages = [page([one, two], 5, true, 'next'), page([three, four, pull(5, cutoff)], 5)]
  const fromMs = Date.parse(start)
  assert.deepEqual(activity(pages, cutoff), {
    project: 'aiur', fromMs, untilMs: Date.parse(cutoff),
    repositories: [{ id: 'aiur-team/aiur', name: 'Aiur V1', merged: 2 }],
    hours: Array.from({ length: 72 }, (_, i) => ({
      fromMs: fromMs + i * 3_600_000, merged: [i < 2 ? 1 : 0], open: i === 0 || i === 71 ? 2 : 1,
    })),
  })
})

test('a missing page or disputed timeline cannot stand in for a measured zero', () => {
  const valid = page([pull(1)])
  const changed = (fields: object) => [page([{ ...pull(1), ...fields }])]
  const incomplete = { pageInfo: { hasNextPage: true }, nodes: [] }
  for (const bad of [
    [], [page([pull(1)], 2)], [page([pull(1)], 1, true)], [page([pull(1), pull(1)])],
    [{ ...valid, errors: [{ message: 'partial' }] }],
    changed({ baseRefName: 'main' }), changed({ state: 'CLOSED' }), changed({ mergedAt: earlier }),
    changed({ timelineItems: incomplete }), changed({ timelineItems: null }),
    [page([pull(1, earlier, [at('BaseRefChangedEvent', start)])])],
  ]) assert.throws(() => activity(bad, cutoff))
})

test('ten open plus four new, three merged, two closed and one reopened still leaves ten', () => {
  const delayed = merged(1, start, '2026-12-24T07:05:01Z')
  delayed.closedAt = '2026-12-24T07:05:01Z'
  const rows = [
    delayed, merged(2, start), merged(3, start),
    pull(4, earlier, [at('ClosedEvent', start), at('ReopenedEvent', start)]),
    { ...pull(5, earlier, [at('ClosedEvent', start)]), state: 'CLOSED', closedAt: start },
    ...[6, 7, 8, 9, 10].map(n => pull(n)),
    merged(11, '2026-12-24T07:04:59Z', start),
    ...[12, 13, 14, 15].map(n => ({ ...pull(n, start), isDraft: true })),
  ]
  const input = [page(rows)]
  const result = activity(input, cutoff)
  assert.equal(result.repositories[0].merged, 3)
  assert.equal(result.hours[0].merged[0], 3)
  assert.ok(result.hours.slice(1).every(row => row.merged[0] === 0))
  assert.ok(result.hours.every(row => row.open === 10))
  assert.deepEqual(activity(input, cutoff), result)
})

test('reject a private or wrong repository, nulls, a repeated cursor, or a changing population', () => {
  const first = page([pull(1)], 2, true, 'next')
  const second = page([pull(2)], 2)
  const foreign = (changes: object) => ({ data: { repository: { ...second.data.repository, ...changes } } })
  for (const other of [
    null, { data: { repository: null } }, foreign({ nameWithOwner: 'aiur-team/other' }),
    foreign({ isPrivate: true }), foreign({ isPrivate: undefined }),
    page([null], 2), page([pull(2)], 2, false, 'next'), page([pull(2)], 3),
    page([pull(2)], 2, false, ''), page([pull(2, '2026-12-01T00:00:00Z')], 2),
  ]) assert.throws(() => activity([first, other], cutoff))
})

test('a merge needs both terminal events, matching dates and a consistent earlier lifecycle', () => {
  const valid = merged(1, start)
  const { timelineItems } = valid
  const events = (...nodes: ReturnType<typeof at>[]) => ({ timelineItems: { ...timelineItems, nodes } })
  const [merge, close] = timelineItems.nodes
  for (const changes of [
    { number: 0 }, { number: 1.5 }, { number: '1' }, { createdAt: '2026-02-30T07:05:00Z' },
    { createdAt: secondHour }, { mergedAt: null }, { closedAt: null }, { state: 'CLOSED' },
    { closedAt: '2026-12-24T07:05:02Z' }, { mergedAt: '2026-12-24T07:04:58Z' },
    events(), events(merge), events(close), events(close, merge), events(merge, close, close),
    events(at('MergedEvent', '2026-12-24T07:05:01Z'), close),
    events(merge, at('ClosedEvent', secondHour)), events(at('MergedEvent', earlier), close),
    events(at('ReopenedEvent', earlier), merge, close), events(at('ClosedEvent', earlier), merge, close),
    events(at('ClosedEvent', start), at('ReopenedEvent', earlier), merge, close),
    events(at('BaseRefChangedEvent', earlier), merge, close),
  ]) assert.throws(() => activity([page([{ ...valid, ...changes }])], cutoff))
  for (const date of ['invalid', '2026-12-27', '2026-12-27T07:05:00', '2026-12-32T07:05:00Z']) {
    assert.throws(() => activity([page([valid])], date))
  }
})

function command(arg: string, input = '') {
  const example = fileURLToPath(new URL('./activity.mts', import.meta.url))
  return spawnSync(process.execPath, [example, arg], { input, encoding: 'utf8' })
}

test('the CLI prints a metadata-only query or just a public aggregate, and never echoes rejected input', () => {
  const query = command('--query')
  assert.equal(query.status, 0)
  assert.match(query.stdout, /repository\(owner: "aiur-team", name: "aiur"\)/)
  assert.match(query.stdout, /pullRequests\(baseRefName: "v1", first: 60, after: \$endCursor/)
  assert.match(query.stdout, /BASE_REF_CHANGED_EVENT/)
  assert.doesNotMatch(query.stdout, /\b(?:author|login|title|body|comments|reviewers|states|isDraft)\b/)
  const pages = [page([{ ...pull(123456), extra: 'sensitive' }])]
  const fresh = command(cutoff, JSON.stringify(pages))
  assert.equal(fresh.status, 0)
  assert.equal(fresh.stderr, '')
  assert.deepEqual(JSON.parse(fresh.stdout), activity(pages, cutoff))
  assert.doesNotMatch(fresh.stdout, /sensitive|123456/)
  pages[0].data.repository.isPrivate = true
  for (const input of ['sensitive', JSON.stringify(pages)]) {
    const rejected = command(cutoff, input)
    assert.equal(rejected.status, 1)
    assert.equal(rejected.stdout, '')
    assert.doesNotMatch(rejected.stderr, /sensitive|123456/)
  }
})
