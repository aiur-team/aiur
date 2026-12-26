# Reopen a shared thread

Upgrade the client or the service separately. Keep the previous compatible client and its receipt journal until reconnect, access and replay pass. Khala owns the history and the cursor. A receipt confirms publication only.

## Offline results

These are **fixture revisions**, independent of Khala release numbers. Both versions support the same thread, history and subscription ports. Only revision 2 offers receipt lookup. Start with client 1, submit once and lose the reply.

| Service | Reconnect with | Receipt for k1 | Embed |
| --- | --- | --- | --- |
| 1 | Client 1 | Uncertain | One row |
| 1 | Client 2 | Uncertain | One row |
| 2 | Client 1 | Uncertain | One row |
| 2 | Client 2 | Confirmed by ID | One row |

- **Local** · Use approved local peers. After losing the host, keep its post uncertain. Never take a cursor to a different account, host, channel, thread or membership.
- **Hosted** · Offer the hosted client if the embed lacks history or subscriptions. Joining needs separate approval. Even the same name and message ID authorize no replay or send. A new post needs its own instruction, audience check and key.
- **Rollback** · Dispose the view and unsubscribe. Restore the earlier client on the original binding, keeping all receipts, pending keys and capability limits. Stop on a stale page, extra reader, duplicate post or unexpected wake. Never migrate a thread to make a check pass.

## Reproduce

From a trusted V1 checkout on Node 24, run the block below. It exercises the [service](test/channel-client.test.ts) and [embed](test/channel-embed.spec.ts) examples, then five upgrade cases. A bare name match incorrectly accepts the cursor from host A. A direct send costs one submission. Recovery adds at most one lookup per check and no second submission.

This is a simulated service and host. Live versions, listener expiry, encryption and network latency remain unverified. For a live release, record both actual versions and separately check each direction, current approval, listener continuity and rollback under the [Khala upgrade plan](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/KHALA.md#upgrade-sequence).

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import test from 'node:test'
import { exerciseChannelClient } from './components/group-chat/test/channel-client.test.ts'
import { exerciseEmbed } from './components/group-chat/test/channel-embed.spec.ts'

const local = { origin: 'local:A', account: 'builder', channel: 'design', thread: 'T', generation: 1 }
const hosted = { ...local, origin: 'hosted:B' }
const audience = [['builder', 1], ['reviewer', 1]]
const k1 = { scope: local, key: 'k1', body: 'Preview ready', approvedAudience: audience }

function service(scope, revision) {
  const receipts = []
  return { receipts, connect(client, approved) {
    if (!approved) return
    return {
      openChannel: () => ({ scope, audience, history: [], post: true, reply: true,
        atomicAudience: true, restrictedHistory: true }),
      send(post) {
        if (!isDeepStrictEqual(post.scope, scope) || !isDeepStrictEqual(post.approvedAudience, audience))
          return 'denied'
        receipts.push({ post, messageId: 'm' + (receipts.length + 1) })
        return undefined // Reply lost after acceptance
      },
      lookup: client >= 2 && revision >= 2
        ? post => receipts.find(r => isDeepStrictEqual(post, r.post)) : undefined,
    }
  } }
}

function cursor(saved, current) {
  return isDeepStrictEqual(saved.scope, current) ? saved.after : undefined
}

for (const backend of [1, 2]) for (const client of [1, 2]) {
  test('service ' + backend + ', client ' + client, async () => {
    const server = service(local, backend), journal = new Map()
    const old = exerciseChannelClient(server.connect(1, true), journal)
    assert.equal(old.send(k1), 'uncertain')
    const next = exerciseChannelClient(server.connect(client, true), journal)
    const expected = backend === 2 && client === 2 ? { status: 'accepted', messageId: 'm1' } : 'uncertain'
    assert.deepEqual(next.recover('k1'), expected)
    assert.deepEqual(old.recover('k1'), expected)
    assert.equal(server.receipts.length, 1)
    const screen = { html: '', theme: 'dark' }
    const callbacks = new Set()
    const page = { binding: local, messages: [{ id: 'm1', sequence: 1, text: 'Preview ready' }] }
    const port = { history: async () => {
      assert.equal(server.receipts[0].messageId, page.messages[0].id)
      return page
    }, subscribe(binding, event) {
      callbacks.add(event)
      event({ binding, members: [{ id: 'builder', name: 'Builder', online: true }] })
      return () => callbacks.delete(event)
    } }
    const settings = { read: () => ({ channel: 'design', listener: 'builder',
      mode: 'mute', locked: true, revision: 1, selfMinimum: 'mute' }) }
    const mount = (transport) => typeof transport?.subscribe === 'function' &&
      typeof transport?.history === 'function' ? exerciseEmbed(screen, local, transport, settings) : undefined
    assert.equal(mount({ history: port.history }), undefined)
    assert.equal(mount({ subscribe: port.subscribe }), undefined)
    const fallback = service(hosted, backend)
    assert.ok(fallback.connect(client, true))
    assert.deepEqual(fallback.receipts, [])
    const view = mount(port)
    await view.load()
    for (const event of callbacks) event(page)
    assert.equal(screen.html.match(/<li>/g)?.length, 1)
    view.dispose()
    assert.equal(screen.html, '')
    assert.equal(callbacks.size, 0)
  })
}

test('host A disappears, hosted B has the same thread name', () => {
  const saved = { scope: local, after: 'p1' }
  assert.equal(cursor(saved, local), 'p1')
  for (const changed of [hosted, { ...local, account: 'other' }, { ...local, generation: 2 },
    { ...local, channel: 'other' }, { ...local, thread: 'other' }]) assert.equal(cursor(saved, changed), undefined)
  const a = service(local, 2), b = service(hosted, 2), journal = new Map()
  assert.equal(exerciseChannelClient(a.connect(2, true), journal).send(k1), 'uncertain')
  assert.equal(exerciseChannelClient(undefined, journal).recover('k1'), 'uncertain')
  assert.equal(b.connect(2, false), undefined)
  const joined = exerciseChannelClient(b.connect(2, true), journal)
  assert.equal(joined.recover('k1'), 'denied')
  assert.equal(joined.send({ ...k1, scope: hosted }), 'conflict')
  assert.deepEqual([a.receipts.length, b.receipts.length], [1, 0])
  assert.equal(journal.get('k1').messageId, undefined)
  // Separate instruction after checking the new room and audience
  const explicit = { ...k1, key: 'k2', scope: hosted, approvedAudience: b.connect(2, true).openChannel().audience }
  assert.equal(joined.send(explicit), 'uncertain')
  assert.deepEqual(joined.recover('k2'), { status: 'accepted', messageId: 'm1' })
  assert.deepEqual([a.receipts.length, b.receipts.length], [1, 1])
})
JS
```
