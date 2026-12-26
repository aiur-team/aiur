import assert from 'node:assert/strict'
import test from 'node:test'
import { previewUnread, previews, type WeakerPreview } from './preview.mts'

test('BO-36 refused: a mailbox is never opened for a preview', () => {
  const mail = { channel: 'mailbox', origin: null, id: 'm', text: 'x' } as const
  assert.deepEqual([previewUnread([mail], ['mailbox']), previewUnread([mail], [])], [{ count: 0, shown: [], opened: 0, gaps: ['mailbox'] },
    { count: 0, shown: [], opened: 0, gaps: [] }])
})

test('BO-36 bounded: every small preview', () => {
  assert.deepEqual(previews(), { count: 4_100, total: 4_030, found: [] })
  // An origin can have the same text as the name of an unproven copy.
  assert.equal(previewUnread([{ channel: 'bus', origin: null, id: 'x', text: 'a' }, { channel: 'chat', origin: 'copy bus x', id: 'y', text: 'b' }], ['bus', 'chat']).count, 2)
})

test('BO-36 negative control: each weaker preview breaks the promise it should keep', () => {
  const unread: Record<WeakerPreview, string> = { 'count each copy': 'counted twice', 'equal text is one message': 'message hidden', 'open the mailbox': 'marked as read',
    'count before the access check': 'private count shown',
    'an unproven copy is the same': 'message hidden' }
  for (const [weaker, fault] of Object.entries(unread)) assert.ok(previews(weaker as WeakerPreview).found.includes(fault), weaker)
})
