import assert from 'node:assert/strict'
import test from 'node:test'
import { previewUnread, type UnreadLink, type UnreadSource } from './preview.ts'

const message = { project: 'P', source: 'bus', object: 'M', revision: 1 }
const mirror = { ...message, source: 'chat', object: 'mirror', origin: message, proven: true }
const second = { ...message, source: 'chat', object: 'Y' }
const projects = ['P']
const mail = { project: 'P', source: 'mail' }
const empty = { count: 0, rows: [], gaps: [] }

// Simulated message bus, Khala membership and a mailbox whose only read acknowledges.
function fixture() {
  const effects = { acknowledged: 0, woke: 0, body: 0, cursor: 0 }
  const seen: string[] = []
  const members = new Set(['bus', 'chat', 'mail'])
  const allowed = (source: string) => () => members.has(source)
  const items = {
    bus: [message],
    chat: [mirror, second],
  }
  const page = (source: 'bus' | 'chat'): UnreadSource => ({
    allowed: allowed(source), requiresAck: false,
    preview() {
      seen.push(source)
      return { complete: true, items: items[source].map(item => ({
        ...item,
        get body() { effects.body++; return 'Same private text' },
      })) }
    },
  })
  const mailbox = {
    allowed: allowed('mail'), requiresAck: true,
    preview() { effects.acknowledged++; effects.cursor++; return { complete: true, items: [] } },
    wake() { effects.woke++ },
  }
  const sources = { bus: page('bus'), chat: page('chat'), mail: mailbox }
  return { members, sources, seen, effects }
}

test('two previews count an attested forward once, retain an unrelated message and leave a consuming source untouched', () => {
  const { sources, seen, effects } = fixture()
  const expected = { count: 2, rows: [{ link: message }, { link: second }], gaps: [mail] }
  assert.deepEqual(previewUnread({ projects, sources }), expected)
  assert.deepEqual(previewUnread({ projects, sources: { chat: sources.chat, mail: sources.mail, bus: sources.bus } }), expected)
  assert.deepEqual(seen.sort(), ['bus', 'bus', 'chat', 'chat'])
  assert.deepEqual(effects, { acknowledged: 0, woke: 0, body: 0, cursor: 0 })
})

test('an unconfigured origin leaves a gap on the visible copy source only', () => {
  const { sources: { chat } } = fixture()
  const gaps = [{ project: 'P', source: 'chat' }]
  assert.deepEqual(previewUnread({ projects, sources: { chat } }), { count: 1, rows: [{ link: second }], gaps })
  chat.preview = () => ({ complete: true, items: [mirror] })
  assert.deepEqual(previewUnread({ projects, sources: { chat } }), { ...empty, gaps })
})

test('a broken forwarding adapter cannot prevent unrelated previews or expose the source text', () => {
  const { sources: { bus, chat } } = fixture()
  const broken = { ...mirror, get origin(): never { throw new Error('Private details') } }
  chat.preview = () => ({ complete: true, items: [broken, second] })
  assert.deepEqual(previewUnread({ projects, sources: { chat, bus } }), {
    count: 2, rows: [{ link: message }, { link: second }], gaps: [{ project: 'P', source: 'chat' }],
  })
})

test('a forwarded reference grants no source access or private count after membership changes', () => {
  const { sources, seen, members } = fixture()
  assert.equal(previewUnread({ projects, sources }).count, 2)
  members.delete('bus')
  for (let n = 0; n < 2; n++) {
    assert.deepEqual(previewUnread({ projects, sources }), { count: 1, rows: [{ link: second }], gaps: [mail] })
  }
  assert.deepEqual(seen.filter(source => source === 'bus'), ['bus'])
  members.delete('chat')
  members.delete('mail')
  assert.deepEqual(previewUnread({ projects, sources }), empty)
})

test('a denied item or refused origin cannot reappear through another reader', () => {
  const { sources } = fixture()
  const { bus, chat } = sources
  bus.allowed = (_, item) => !item || item.object !== 'M'
  const query = { projects, sources: { bus, chat } }
  assert.deepEqual(previewUnread(query), { count: 1, rows: [{ link: second }], gaps: [] })
  bus.allowed = () => true
  bus.preview = () => 'forbidden'
  assert.deepEqual(previewUnread(query), { count: 1, rows: [{ link: second }], gaps: [] })
  chat.allowed = (_, item) => !item
  assert.deepEqual(previewUnread(query), empty)
})

test('unproven copies remain separate, equal IDs in different projects or revisions never collapse', () => {
  const chat: UnreadSource = { allowed: () => true, requiresAck: false, preview: project => ({
    complete: true, items: [
      { ...mirror, project, proven: false }, { ...mirror, project, proven: false },
      { ...mirror, project, proven: false, revision: 2 },
    ],
  }) }
  const bus: UnreadSource = { allowed: () => true, requiresAck: false, preview: project => ({
    complete: true, items: [{ ...message, project }, { ...message, project: 'restricted' }],
  }) }
  const expected = ['A', 'B'].flatMap(project => [
    { link: { ...message, project } },
    { link: { project, source: 'chat', object: 'mirror', revision: 1 } },
    { link: { project, source: 'chat', object: 'mirror', revision: 2 } },
  ])
  assert.deepEqual(previewUnread({ projects: ['B', 'A', 'A'], sources: { chat, bus } }),
    { count: 6, rows: expected, gaps: [] })
})

test('OPS-04 a lost listener leaves a gap. Reconnection on the same account reconciles overlapping history', () => {
  const { sources, effects } = fixture()
  const { bus, chat } = sources
  const query = { projects, sources: { chat, bus } }
  const original = chat.preview
  for (const unavailable of [undefined, () => 'unavailable' as const, (): never => { throw Error('timeout') }]) {
    chat.preview = unavailable
    assert.deepEqual(previewUnread(query), {
      count: 1, rows: [{ link: message }], gaps: [{ project: 'P', source: 'chat' }],
    })
  }
  chat.preview = () => ({ complete: true, items: [] })
  assert.deepEqual(previewUnread(query), { count: 1, rows: [{ link: message }], gaps: [] })
  chat.preview = original
  assert.deepEqual(previewUnread(query), { count: 2, rows: [{ link: message }, { link: second }], gaps: [] })
  assert.deepEqual(effects, { acknowledged: 0, woke: 0, body: 0, cursor: 0 })
})

test('missing GitHub metadata and partial pages never fetch, repair or expose a body', () => {
  const link: UnreadLink = { ...message, source: 'github' }
  let repairs = 0
  const item = { ...link, get title() { repairs++; throw Error('network') }, get body() { repairs++; return 'private' } }
  const github: UnreadSource = { requiresAck: false, allowed: () => true, preview: () => ({
    complete: false, items: [item, { ...link, revision: 0 }],
  }) }
  assert.deepEqual(previewUnread({ projects, sources: { github } }), {
    count: 1, rows: [{ link }], gaps: [{ project: 'P', source: 'github' }],
  })
  assert.equal(repairs, 0)
})

test('an acknowledgement-only origin cannot contribute a count through a forwarded pointer', () => {
  const { sources, effects } = fixture()
  sources.bus.requiresAck = true
  const { chat, bus } = sources
  assert.deepEqual(previewUnread({ projects, sources: { chat, bus } }), {
    count: 1, rows: [{ link: second }], gaps: [{ project: 'P', source: 'bus' }],
  })
  assert.equal(effects.acknowledged, 0)
})

test('loss of source membership during refresh invalidates an old per-item grant before merging', () => {
  const { sources } = fixture()
  const { bus, chat } = sources
  let member = true
  bus.allowed = (_, item) => item ? true : member
  chat.preview = () => {
    member = false
    return { complete: true, items: [mirror] }
  }
  assert.deepEqual(previewUnread({ projects, sources: { bus, chat } }), empty)
})
