// Offline BO-49 consumer. Both provider clients and Khala's hosted operations are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'

type Scope = { origin: string, account: string, channel: string, thread: string, generation: number }
type Member = [account: string, generation: number]
type Post = { scope: Scope, key: string, body: string, approvedAudience: Member[] }
type Receipt = { post: Post, messageId: string }
type Attempt = { post: Post, messageId?: string }
type Journal = Map<string, Attempt>
type Message = { messageId: string, sender: string, name: string, body: string }
type Access = {
  scope: Scope, audience: Member[], history: Message[]
  post: boolean, reply: boolean, atomicAudience: boolean, restrictedHistory: boolean
  historicalReceipt?: Scope
}
type Client = {
  openChannel(): Access | undefined
  send(post: Post): Receipt | 'denied' | undefined
  lookup?(original: Post): Receipt | undefined
}

const sender = { origin: 'https://khala.invalid', account: 'A', channel: 'design', thread: 'T', generation: 1 }
const k1: Post = { scope: sender, key: 'k1', body: 'Preview ready', approvedAudience: [['A', 1], ['B', 1]] }

function hostedRoom() {
  const names = new Map([['A', 'Builder'], ['B', 'Reviewer']])
  const generations = new Map([['A', 1], ['B', 1]])
  const generation = (id: string) => generations.get(id) ?? 0
  const audience = (): Member[] => [...names.keys()].map(id => [id, generation(id)])
  const published: Receipt[] = []
  const calls: string[] = []
  const service = {
    names, published, calls, loseReply: false,
    leave(id: string) {
      names.delete(id)
    },
    join(id: string, name: string) {
      if (!names.has(id)) generations.set(id, generation(id) + 1)
      names.set(id, name)
    },
    allow: { post: true, reply: true, atomicAudience: true, restrictedHistory: true },
  }

  function connect(account: string): Client {
    const scope = { ...sender, account, generation: generation(account) }
    const authorized = () => names.has(account) && scope.generation === generation(account)
    return {
      openChannel() {
        if (!authorized()) return
        const history = published.filter(({ post }) => post.approvedAudience.some(
          ([id, granted]) => id === account && granted === scope.generation))
          .map(({ post, messageId }) => ({ messageId, sender: post.scope.account,
            name: names.get(post.scope.account) ?? 'Former member', body: post.body }))
        return { scope, audience: audience(), history, ...service.allow }
      },
      send(post) {
        calls.push('send ' + post.key)
        if (!authorized() || !isDeepStrictEqual(post.scope, scope) || !service.allow.post || !service.allow.reply ||
            !service.allow.atomicAudience || !service.allow.restrictedHistory ||
            !isDeepStrictEqual(new Set(post.approvedAudience), new Set(audience()))) return 'denied'
        const receipt = { post: structuredClone(post), messageId: 'm' + (published.length + 1) }
        published.push(receipt)
        if (!service.loseReply) return receipt
      },
      lookup(original) {
        calls.push('lookup ' + original.key)
        if (!authorized() || !isDeepStrictEqual(original.scope, scope)) return
        return published.find(({ post }) => post.scope.account === account && isDeepStrictEqual(post, original))
      },
    }
  }
  return { service, codex: connect('A'), claude: connect('B'), connect }
}

function publication(attempt: Attempt, receipt: Receipt | undefined) {
  if (receipt?.messageId && isDeepStrictEqual(attempt.post, receipt.post)) attempt.messageId = receipt.messageId
  return attempt.messageId ? { status: 'accepted', messageId: attempt.messageId } as const : 'uncertain'
}

/** Exercise one simulated client. Reuse the sender's journal across reconnects to avoid resubmission. */
export function exerciseChannelClient(client: Client | undefined, journal: Journal = new Map()) {
  const rows = new Map<string, Message>()
  let previous: Scope | undefined
  function recover(key: string) {
    const attempt = journal.get(key)
    const grant = client?.openChannel()
    if (!attempt || !grant) return 'uncertain'
    const original = attempt.post.scope
    if (!isDeepStrictEqual(original, grant.scope)) {
      const { generation } = grant.scope
      if (generation <= original.generation || !isDeepStrictEqual(grant.scope, { ...original, generation }) ||
          !isDeepStrictEqual(grant.historicalReceipt, original) || !client?.lookup) return 'denied'
    }
    return publication(attempt, attempt.messageId ? undefined : client?.lookup?.(structuredClone(attempt.post)))
  }
  return {
    recover,
    send(post: Post) {
      const prior = journal.get(post.key)
      if (prior && !isDeepStrictEqual(prior.post, post)) return 'conflict'
      if (!client) return prior ? 'uncertain' : 'unsupported'
      const grant = client.openChannel()
      if (!grant || !isDeepStrictEqual(grant.scope, post.scope)) return 'denied'
      if (prior) return recover(post.key)
      if (!grant.post || !isDeepStrictEqual(new Set(grant.audience), new Set(post.approvedAudience))) return 'denied'
      if (!grant.atomicAudience || !grant.restrictedHistory || !grant.reply) return 'unsupported'

      const attempt = { post: structuredClone(post) }
      journal.set(post.key, attempt)
      const reply = client.send(post)
      if (reply === 'denied') {
        journal.delete(post.key)
        return reply
      }
      return publication(attempt, reply)
    },
    replay() {
      const grant = client?.openChannel()
      if (!isDeepStrictEqual(previous, grant?.scope)) rows.clear()
      previous = grant?.scope
      for (const message of grant?.history ?? []) rows.set(message.messageId, message)
      return [...rows.values()]
    },
  }
}

test('Simulated Codex and Claude clients keep one server ID across a recipient rename and replay', () => {
  const { service, codex, claude } = hostedRoom()
  const a = exerciseChannelClient(codex), b = exerciseChannelClient(claude)
  assert.deepEqual(service.calls, [])
  assert.deepEqual(a.send(k1), { status: 'accepted', messageId: 'm1' })
  const m1 = { messageId: 'm1', sender: 'A', name: 'Builder', body: 'Preview ready' }
  assert.deepEqual(b.replay(), [m1])
  service.names.set('B', 'Editor')
  assert.deepEqual(b.replay(), [m1])
  service.names.set('A', 'Editor')
  assert.deepEqual(a.send({ ...k1, key: 'k2' }), { status: 'accepted', messageId: 'm2' })
  const renamed = { ...m1, name: 'Editor' }
  assert.deepEqual(b.replay(), [renamed, { ...renamed, messageId: 'm2' }])
  assert.deepEqual(service.calls, ['send k1', 'send k2'])
})

test('Lost reply leaves a single publication uncertain until the original client can find it', () => {
  const { service, codex, claude } = hostedRoom()
  const journal: Journal = new Map()
  service.loseReply = true
  const offline = exerciseChannelClient({ ...codex, lookup: undefined }, journal)
  assert.equal(offline.send(k1), 'uncertain')
  assert.deepEqual(exerciseChannelClient(claude).replay().map(m => m.messageId), ['m1'])
  assert.equal(exerciseChannelClient(claude, journal).recover('k1'), 'denied')
  assert.equal(offline.send(k1), 'uncertain')
  const pending = exerciseChannelClient({ ...codex, lookup: () => undefined }, journal)
  assert.equal(pending.recover('k1'), 'uncertain')
  assert.deepEqual(service.calls, ['send k1'])
  const resumed = exerciseChannelClient(codex, journal)
  assert.deepEqual(resumed.recover('k1'), { status: 'accepted', messageId: 'm1' })
  assert.deepEqual(resumed.send(k1), { status: 'accepted', messageId: 'm1' })
  assert.deepEqual(service.calls, ['send k1', 'lookup k1'])
})

test('No send on an unavailable client or without both fixed audience and history guarantees', () => {
  assert.equal(exerciseChannelClient(undefined).send(k1), 'unsupported')
  for (const missing of ['atomicAudience', 'restrictedHistory', 'reply'] as const) {
    const { service, codex } = hostedRoom()
    service.allow[missing] = false
    assert.equal(exerciseChannelClient(codex).send(k1), 'unsupported', missing)
    assert.deepEqual(service.calls, [])
  }
})

test('A direct post gets the same ID. An unrelated acknowledgement still leaves publication uncertain.', () => {
  const direct = hostedRoom().codex.send(k1)
  assert.ok(direct && direct !== 'denied')
  assert.equal(direct.messageId, 'm1')
  const { service, codex } = hostedRoom()
  const sender = exerciseChannelClient({ ...codex, send(post) {
    codex.send(post)
    return { ...direct, post: { ...post, key: 'unrelated' } }
  } })
  assert.equal(sender.send(k1), 'uncertain')
  assert.deepEqual(sender.recover('k1'), { status: 'accepted', messageId: 'm1' })
  assert.deepEqual(service.calls, ['send k1', 'lookup k1'])
})

test('The destination checks the approved IDs at publication, even after a successful preview', () => {
  for (const replace of [false, true]) {
    const { service, codex } = hostedRoom()
    const preview = codex.openChannel()!
    const approved = { ...k1, approvedAudience: preview.audience }
    assert.deepEqual(preview.audience, [['A', 1], ['B', 1]])
    const racing = exerciseChannelClient({ ...codex, send(post) {
      if (replace) service.leave('B')
      service.join('C', 'Reviewer')
      return codex.send(post)
    } })
    assert.equal(racing.send(approved), 'denied')
    assert.deepEqual(service.calls, ['send k1'])
    assert.deepEqual(service.published, [])
    // The next preview already shows the change. Withhold even the conditional write.
    assert.equal(racing.send(approved), 'denied')
    assert.deepEqual(service.calls, ['send k1'])
  }
})

test('A later reader cannot recover the fixed post. Losing approval clears the old history.', () => {
  const { service, codex, claude, connect } = hostedRoom()
  const a = exerciseChannelClient(codex), b = exerciseChannelClient(claude)
  service.allow.post = false
  assert.equal(a.send(k1), 'denied')
  service.allow.post = true
  assert.deepEqual(a.send(k1), { status: 'accepted', messageId: 'm1' })
  service.join('C', 'Reviewer')
  assert.deepEqual(b.replay().map(m => m.messageId), ['m1'])
  assert.deepEqual(exerciseChannelClient(connect('C')).replay(), [])
  service.leave('B')
  assert.deepEqual(b.replay(), [])
  service.join('B', 'New Reviewer')
  assert.deepEqual(exerciseChannelClient(connect('B')).replay(), [])
  assert.deepEqual(b.replay(), [])
  assert.deepEqual(service.calls, ['send k1'])
})

test('Even the same ID needs fresh audience approval after leaving and rejoining', () => {
  const { service, codex, claude, connect } = hostedRoom()
  const racing = exerciseChannelClient({ ...codex, send(post) {
    service.leave('B')
    service.join('B', 'Reviewer')
    return codex.send(post)
  } })
  assert.equal(racing.send(k1), 'denied')
  assert.deepEqual(service.published, [])
  assert.equal(claude.openChannel(), undefined)
  const a = exerciseChannelClient(codex)
  assert.equal(a.send(k1), 'denied')
  const approved = { ...k1, approvedAudience: codex.openChannel()!.audience }
  assert.deepEqual(a.send(approved), { status: 'accepted', messageId: 'm1' })
  assert.deepEqual(exerciseChannelClient(connect('B')).replay().map(m => m.messageId), ['m1'])
})

test('Changing any part of the original intent cannot settle or repeat a lost post', () => {
  const { service, codex } = hostedRoom()
  const journal: Journal = new Map()
  service.loseReply = true
  assert.equal(exerciseChannelClient(codex, journal).send(k1), 'uncertain')
  for (const post of [
    { ...k1, key: 'other' }, { ...k1, body: 'Other' }, { ...k1, approvedAudience: [['A', 1], ['C', 1]] },
    ...[{ origin: 'https://other.invalid' }, { account: 'B' }, { channel: 'other' },
      { thread: 'U' }, { generation: 2 }].map(change => ({ ...k1, scope: { ...sender, ...change } })),
  ] satisfies Post[]) {
    const wrong = exerciseChannelClient({ ...codex, lookup: () => ({ post, messageId: 'm2' }) }, journal)
    assert.equal(wrong.recover('k1'), 'uncertain')
    if (post.key === 'k1') assert.equal(wrong.send(post), 'conflict')
  }
  assert.deepEqual(exerciseChannelClient(codex, journal).recover('k1'), { status: 'accepted', messageId: 'm1' })
  assert.deepEqual(service.calls, ['send k1', 'lookup k1'])
})

test('Rejoining needs a separate receipt grant for the original membership, never a new send', () => {
  const { service, codex } = hostedRoom()
  const journal: Journal = new Map()
  service.loseReply = true
  assert.equal(exerciseChannelClient(codex, journal).send(k1), 'uncertain')
  const rejoined = { ...codex.openChannel()!, scope: { ...sender, generation: 2 }, history: [] }
  const current = exerciseChannelClient({ ...codex, openChannel: () => rejoined }, journal)
  assert.equal(current.recover('k1'), 'denied')
  const granted = exerciseChannelClient({ ...codex,
    openChannel: () => ({ ...rejoined, historicalReceipt: sender }) }, journal)
  assert.deepEqual(granted.recover('k1'), { status: 'accepted', messageId: 'm1' })
  assert.equal(granted.send(k1), 'denied')
  assert.deepEqual(granted.replay(), [])
  assert.deepEqual(service.calls, ['send k1', 'lookup k1'])
})

test('OPS-07 and INT-24 · a lost native reply never triggers a bridge or proves worker consumption', () => {
  const { codex, service } = hostedRoom()
  const scope = { ...sender, origin: 'native:session-7' }
  const direct = { ...k1, scope }
  const calls: string[] = []
  const queue: Receipt[] = []
  const native: Client = {
    openChannel: () => ({ ...codex.openChannel()!, scope }),
    send(post) {
      calls.push('submit')
      queue.push({ post, messageId: 'M' })
      return undefined
    },
    lookup(original) {
      calls.push('lookup')
      return queue.find(r => r.post.key === original.key)
    },
  }
  const journal: Journal = new Map()
  assert.equal(exerciseChannelClient(native, journal).send(direct), 'uncertain')
  const bridge = exerciseChannelClient(codex, journal)
  assert.deepEqual(bridge.replay(), [])
  assert.equal(bridge.recover('k1'), 'denied')
  assert.equal(bridge.send(k1), 'conflict')
  const unrelated = { run: 'other', turn: 't1', body: 'Preview ready' }
  const resumed = exerciseChannelClient({ ...native, lookup(original) {
    const receipt = native.lookup!(original)
    return receipt && { ...receipt, queued: true, nearbyTranscript: unrelated }
  } }, journal)
  assert.deepEqual(resumed.recover('k1'), { status: 'accepted', messageId: 'M' })
  assert.equal(bridge.send(k1), 'conflict')
  assert.deepEqual(calls, ['submit', 'lookup'])
  assert.deepEqual(service.calls, [])
})
