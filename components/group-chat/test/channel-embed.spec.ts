// Offline game editor fixture. Khala history, subscription and the rendering host are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { previewMode, type Preview } from '../../message-delivery/policy.ts'
import { changeMode, type Authority, type Setting } from '../../message-delivery/settings.ts'

type Binding = { origin: string, account: string, channel: string, thread: string, generation: number }
type Message = { id: string, sequence: number, text: string }
type Member = { id: string, name: string, online: boolean }
type Page = { binding: Binding, messages: Message[] }
type Update = Page | { binding: Binding, members: Member[] }
type Source = {
  history(binding: Binding): Promise<Page>
  subscribe(binding: Binding, update: (event: Update) => void): () => void
}
type Preferences = { read(): Preview['settings'], authority: Authority }
type Host = { theme: 'light' | 'dark', html: string, preference: Preview['requested'] }

const room = { origin: 'https://khala.invalid', account: 'A', channel: 'design', thread: 'T', generation: 1 }
const roster = [{ id: 'A', name: 'Builder', online: true }, { id: 'B', name: 'Reviewer', online: true }]
const m1 = { id: 'm1', sequence: 1, text: 'Preview ready' }
const m2 = { id: 'm2', sequence: 2, text: 'Checking controls' }
const m3 = { id: 'm3', sequence: 3, text: 'Preview ready' }

function channel() {
  const readers = new Set<(event: Update) => void>()
  const pages: PromiseWithResolvers<Page>[] = []
  const subscriptions: Binding[] = [], reads: Binding[] = []
  const port: Source = {
    history(binding) {
      reads.push(binding)
      const next = Promise.withResolvers<Page>()
      pages.push(next)
      return next.promise
    },
    subscribe(binding, update) {
      subscriptions.push(binding)
      readers.add(update)
      return () => readers.delete(update)
    },
  }
  return { port, readers, pages, reads, subscriptions, publish(event: Update) {
    for (const update of readers) update(event)
  } }
}

function text(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// Simulated settings store and authenticated actor. Message Delivery owns preview and write policy.
function preferences() {
  const state: Preview['settings'] = { channel: 'design', listener: 'A', mode: 'sync',
    locked: false, revision: 4, selfMinimum: 'mute' }
  const writes: Setting[] = []
  function as(role: 'owner' | 'agent'): Authority {
    return { transact(scope, apply) {
      assert.equal(scope, '["A","channel","design"]')
      const { mode, revision, locked, selfMinimum } = state
      const { result, save } = apply({ setting: { mode, revision, notice: null }, locked, selfMinimum, pending: 2 },
        { role, id: role === 'owner' ? 'creator' : 'A' })
      if (save) {
        assert.ok(save.mode === 'mute' || save.mode === 'async' || save.mode === 'sync' || save.mode === 'steer')
        state.mode = save.mode
        state.revision = save.revision
        writes.push(save)
      }
      return result
    } }
  }
  return { state, writes, owner: as('owner'), port: { read: () => ({ ...state }), authority: as('agent') } }
}

/** Mount a single thread using the supplied ports. The host controls its theme. */
export function exerciseEmbed(host: Host, binding: Binding, port: Source, settings: Preferences) {
  const messages = new Map<string, Message>()
  let members: Member[] = []
  let active = true
  let unsubscribe: (() => void) | undefined
  host.html = ''

  function preview(request?: Preview['requested']) {
    if (!active || !members.length) return
    const current = settings.read()
    const { account: listener, channel } = binding
    const requested = request ?? current.mode
    const plan = previewMode({ settings: current, channel, listener, requested, actor: 'self', target: 'pull',
      adapter: { verified: false, ping: false, wake: false, queue: false, steer: false },
      addressed: false, fromAgent: null })
    return { ...plan, locked: current.locked, apply() {
      if (!active || plan.effective !== requested) return 'denied'
      const result = changeMode({ listener, channel, requested, expectedRevision: plan.revision }, settings.authority)
      render()
      return result
    } }
  }

  function render() {
    if (!active || !members.length) return
    const current = preview()
    const mode = current?.effective
    const label = mode ? mode[0].toUpperCase() + mode.slice(1) + (current.locked ? ' · owner locked' : '') : 'Unavailable'
    const people = members.map(m => text(m.name) + (m.online ? ' · online' : ' · offline')).join(', ')
    const rows = [...messages.values()].sort((a, b) => a.sequence - b.sequence)
      .map(m => '<li>' + text(m.text) + '</li>').join('')
    host.html = '<section aria-label="Shared chat" style="color-scheme: ' + host.theme +
      '; color: CanvasText; background: Canvas"><output aria-label="Listener">' + label +
      '</output><p aria-label="Members">' + people + '</p><ol>' + rows + '</ol></section>'
  }

  function dispose() {
    if (!active) return
    active = false
    members = []
    messages.clear()
    host.html = ''
    unsubscribe?.()
  }

  function update(event: Update) {
    if (!active || !isDeepStrictEqual(event.binding, binding)) return
    if ('members' in event) {
      if (!event.members.some(m => m.id === binding.account)) return dispose()
      members = event.members
    } else if (members.length) {
      for (const message of event.messages) messages.set(message.id, message)
    }
    if (members.length) render()
  }

  unsubscribe = port.subscribe(binding, update)
  if (!active) unsubscribe()
  return { dispose, refresh: render, preview: (mode = host.preference) => preview(mode), async load() {
    if (active && members.length) update(await port.history(binding))
  } }
}

test('The themed view shows a locked listener and three unique rows without a read badge', async () => {
  const source = channel()
  const host: Host = { theme: 'dark', html: '', preference: 'sync' }
  const prefs = preferences()
  prefs.state.locked = true
  prefs.state.mode = 'mute'
  const view = exerciseEmbed(host, room, source.port, prefs.port)
  source.publish({ binding: room, members: roster })
  const loaded = view.load()
  source.pages[0].resolve({ binding: room, messages: [m1, m2] })
  await loaded
  assert.deepEqual(source.subscriptions, [room])
  assert.deepEqual(source.reads, [room])
  assert.match(host.html, /<ol><li>Preview ready<\/li><li>Checking controls<\/li><\/ol>/)
  source.publish({ binding: room, messages: [m2, m3] })
  assert.equal(host.html.match(/<li>/g)?.length, 3)
  assert.match(host.html, /<ol><li>Preview ready<\/li><li>Checking controls<\/li><li>Preview ready<\/li><\/ol>/)
  assert.match(host.html, /color-scheme: dark/)
  assert.match(host.html, /Reviewer · online/)
  assert.match(host.html, /Mute · owner locked/)
  assert.doesNotMatch(host.html, /\b(read|consumed|seen)\b/i)
  const pending = view.load()
  source.publish({ binding: room, members: [roster[1]] })
  assert.equal(host.html, '')
  assert.equal(source.readers.size, 0)
  source.pages[1].resolve({ binding: room, messages: [m1] })
  await pending
  assert.equal(host.html, '')
  assert.equal(view.preview(), undefined)
})

test('Rejoining cannot revive a delayed page, disposed subscription or previous mode callback', async () => {
  const source = channel(), prefs = preferences()
  const host: Host = { theme: 'light', html: '', preference: 'sync' }
  const view = exerciseEmbed(host, room, source.port, prefs.port)
  source.publish({ binding: room, members: roster })
  const [queued] = source.readers
  const stale = view.preview('mute')!
  const pending = view.load()
  source.publish({ binding: room, members: [] })
  const next = { ...room, generation: 2 }
  const joined = exerciseEmbed(host, next, source.port, prefs.port)
  source.publish({ binding: next, members: [roster[0]] })
  source.publish({ binding: next, messages: [m2] })
  const current = host.html
  assert.match(current, /Checking controls/)
  assert.match(current, /color-scheme: light/)
  assert.doesNotMatch(current, /Reviewer/)
  source.pages[0].resolve({ binding: room, messages: [m1] })
  await pending
  queued({ binding: room, members: roster })
  queued({ binding: room, messages: [m3] })
  assert.equal(stale.apply(), 'denied')
  assert.deepEqual(prefs.writes, [])
  assert.equal(host.html, current)
  assert.equal(source.readers.size, 1)
  joined.dispose()
  assert.equal(source.readers.size, 0)
  assert.equal(host.html, '')
})

test('Only the approved binding can contribute history or roster data, even when live updates arrive first', async () => {
  const source = channel()
  const host: Host = { theme: 'light', html: '', preference: 'sync' }
  const view = exerciseEmbed(host, room, source.port, preferences().port)
  await view.load()
  assert.equal(source.pages.length, 0)
  source.publish({ binding: room, messages: [m3] })
  assert.equal(host.html, '')
  source.publish({ binding: room, members: roster })
  const pending = view.load()
  source.publish({ binding: room, messages: [m2, m3] })
  assert.match(host.html, /<ol><li>Checking controls<\/li><li>Preview ready<\/li><\/ol>/)
  source.pages[0].resolve({ binding: room, messages: [m1, m2] })
  await pending
  assert.match(host.html, /<ol><li>Preview ready<\/li><li>Checking controls<\/li><li>Preview ready<\/li><\/ol>/)
  const current = host.html
  for (const other of [{ origin: 'https://other.invalid' }, { account: 'B' },
    { thread: 'U' }, { channel: 'other' }, { generation: 2 }]) {
    const binding = { ...room, ...other }
    const page = view.load()
    source.pages.at(-1)!.resolve({ binding, messages: [{ ...m1, text: 'Private' }] })
    await page
    source.publish({ binding, members: [] })
    source.publish({ binding, messages: [{ ...m3, text: 'Other' }] })
    assert.equal(host.html, current)
  }
  view.dispose()
})

test('Stale local Sync loses to the owner’s locked Mute without a notice or wake', () => {
  const source = channel(), prefs = preferences()
  const host: Host = { theme: 'dark', html: '', preference: 'sync' }
  const view = exerciseEmbed(host, room, source.port, prefs.port)
  source.publish({ binding: room, members: roster })
  const stale = view.preview()!
  assert.deepEqual([stale.effective, stale.revision, stale.wake], ['sync', 4, false])
  const owner = changeMode({ channel: 'design', listener: 'A', requested: 'mute', expectedRevision: 4 }, prefs.owner)
  assert.ok(typeof owner === 'object' && owner.changed)
  prefs.state.locked = true
  view.refresh()
  assert.match(host.html, /Mute · owner locked/)
  const result = stale.apply()
  assert.ok(typeof result === 'object')
  assert.deepEqual([result.changed, result.effective, result.reason, result.notice], [false, 'mute', 'stale revision', null])
  const restore = view.preview()!
  assert.deepEqual([restore.requested, restore.effective, restore.locked, restore.reason, restore.wake],
    ['sync', 'mute', true, 'owner lock', false])
  assert.equal(restore.apply(), 'denied')
  assert.match(host.html, /Mute · owner locked/)
  assert.deepEqual(prefs.writes, [{ mode: 'mute', revision: 5, notice: null }])
  assert.equal(host.preference, 'sync')
  view.dispose()
})

test('An eligible change requires confirmation, and the authority can still lock it after preview', () => {
  const source = channel(), prefs = preferences()
  const host: Host = { theme: 'dark', html: '', preference: 'sync' }
  const view = exerciseEmbed(host, room, source.port, prefs.port)
  source.publish({ binding: room, members: roster })
  const lower = view.preview('async')!
  assert.equal(lower.effective, 'async')
  assert.match(host.html, /Sync/)
  assert.deepEqual(prefs.writes, [])
  const confirmed = lower.apply()
  assert.ok(typeof confirmed === 'object' && confirmed.changed)
  assert.match(host.html, /Async/)
  const later = view.preview('mute')!
  prefs.state.locked = true
  const denied = later.apply()
  assert.ok(typeof denied === 'object')
  assert.deepEqual([denied.changed, denied.reason, denied.notice], [false, 'owner lock', null])
  assert.deepEqual(prefs.writes, [{ mode: 'async', revision: 5, notice: null }])
  assert.match(host.html, /Async · owner locked/)
  view.dispose()
})

test('Roster names and posts remain text. A settings response for another channel cannot enable changes.', () => {
  const source = channel(), prefs = preferences()
  prefs.state.channel = 'other'
  const host: Host = { theme: 'light', html: '', preference: 'mute' }
  const view = exerciseEmbed(host, room, source.port, prefs.port)
  source.publish({ binding: room, members: [{ ...roster[0], name: '<owner>' }] })
  source.publish({ binding: room, messages: [{ ...m1, text: '<button>Approve & wake</button>' }] })
  assert.match(host.html, /&lt;owner&gt;/)
  assert.match(host.html, /&lt;button&gt;Approve &amp; wake&lt;\/button&gt;/)
  assert.match(host.html, /Unavailable/)
  assert.equal(view.preview()!.apply(), 'denied')
  assert.deepEqual(prefs.writes, [])
  view.dispose()
})
