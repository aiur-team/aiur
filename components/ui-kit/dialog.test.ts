import assert from 'node:assert/strict'
import test from 'node:test'
import { confirmChoice } from './dialog.ts'

// Simulated DOM. Native keyboard routing, trapping and computed focus styles need a browser.
function editor(inShadow = false) {
  let active: Item | undefined
  const watchers = new Set<Observer>()
  class Observer {
    nodes = new Set<Item>()
    records: { removedNodes: Item[] }[] = []
    notify: (records: Observer['records']) => void
    constructor(notify: Observer['notify']) { this.notify = notify }
    observe(node: Item) { this.nodes.add(node); watchers.add(this) }
    takeRecords() { return this.records.splice(0) }
    disconnect() { watchers.delete(this); this.nodes.clear() }
  }
  const doc = {
    defaultView: { MutationObserver: Observer },
    createElement: (tag: string): Item => new Item(tag),
    get activeElement() { return inShadow ? undefined : active },
  }
  class Item extends EventTarget {
    tag: string
    constructor(tag: string) { super(); this.tag = tag }
    ownerDocument = doc
    children: Item[] = []
    parentNode: Item | null = null
    textContent = ''
    type = ''
    className = ''
    disabled = false
    autofocus = false
    open = false
    labels = new Map<string, string>()
    setAttribute(key: string, value: string) { this.labels.set(key, value) }
    get isConnected(): boolean { return this.tag === 'drawer' || this.parentNode?.isConnected === true }
    contains(node: Item): boolean { return this === node || this.children.some(x => x.contains(node)) }
    all(tag: string): Item[] { return [ ...(this.tag === tag ? [this] : []), ...this.children.flatMap(x => x.all(tag)) ] }
    append(...nodes: Item[]) {
      for (const node of nodes) { node.parentNode = this; this.children.push(node) }
    }
    showModal() {
      assert.equal(this.tag, 'dialog')
      assert.ok(this.isConnected)
      this.open = true
      this.all('button').find(x => x.autofocus)?.focus()
    }
    close() { this.open = false; this.dispatchEvent(new Event('close')) }
    remove() {
      const parent = this.parentNode
      if (!parent) return
      parent.children = parent.children.filter(x => x !== this)
      this.parentNode = null
      for (const watch of watchers) if (watch.nodes.has(parent)) {
        watch.records.push({ removedNodes: [this] })
        queueMicrotask(() => { if (watch.records.length) watch.notify(watch.takeRecords()) })
      }
    }
    focus() { if (this.isConnected && !this.disabled) active = this }
    matches(selector: string) { return selector === ':focus' && active === this }
    click() {
      assert.equal(this.type, 'button')
      this.dispatchEvent(new Event('click'))
    }
  }
  const drawer = new Item('drawer'), root = new Item('section'), trigger = new Item('trigger'), fallback = new Item('fallback')
  drawer.open = true
  drawer.append(root)
  root.append(trigger, fallback)
  trigger.focus()
  const asControl = (el: Item) => el as unknown as HTMLElement
  const input = { root: asControl(root), trigger: asControl(trigger), fallback: asControl(fallback), label: 'Approve revision 3?' }
  const open = (signal?: AbortSignal) => confirmChoice({ ...input, signal })
  const dialog = () => root.all('dialog')[0]
  return { drawer, root, trigger, fallback, input, open, dialog, watchers, active: () => active }
}

test('initial safe focus and Escape cancel only the labeled local dialog', async () => {
  const host = editor()
  const result = host.open()
  const dialog = host.dialog()
  assert.ok(dialog?.open)
  assert.equal(dialog.labels.get('aria-label'), host.input.label)
  assert.deepEqual(dialog.all('button').map(button => button.textContent), ['Cancel', 'Confirm'])
  assert.equal(host.active(), dialog.all('button')[0])
  const escape = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' })
  dialog.dispatchEvent(escape)
  assert.ok(escape.defaultPrevented)
  assert.equal(await result, 'cancelled')
  assert.equal(host.drawer.open, true)
  assert.equal(host.active(), host.trigger)
  assert.equal(host.watchers.size, 0)
  assert.equal(host.dialog(), undefined)
})

test('removing the trigger keeps the choice open and returns either decision to the designated fallback once', async () => {
  for (const confirm of [true, false]) {
    const host = editor(), answers: string[] = []
    const result = host.open().then(answer => answers.push(answer))
    const dialog = host.dialog(), [cancel, yes] = dialog.all('button')
    host.trigger.remove()
    await Promise.resolve()
    assert.equal(dialog.open, true)
    const chosen = confirm ? yes : cancel
    chosen.click()
    chosen.click()
    dialog.dispatchEvent(new Event('cancel'))
    await result
    assert.deepEqual(answers, [confirm ? 'confirmed' : 'cancelled'])
    assert.equal(host.active(), host.fallback)
    assert.equal(host.watchers.size, 0)
  }
})

test('replacing a pending Request retires its Enter and click handlers before the replacement can answer', async () => {
  const host = editor()
  const old = host.open()
  const before = host.dialog(), stale = before.all('button')[1]
  const next = confirmChoice({ ...host.input, label: 'Approve revision 4?' })
  stale.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter' }))
  stale.click()
  before.close()
  assert.equal(await old, 'cancelled')
  assert.equal(host.root.all('dialog').length, 1)
  assert.equal(host.active(), host.dialog().all('button')[0])
  host.dialog().all('button')[1].click()
  assert.equal(await next, 'confirmed')
  assert.equal(host.watchers.size, 0)
})

test('a surviving trigger keeps focus in a shadow tree and a disabled trigger uses the fallback', async () => {
  for (const disabled of [false, true]) {
    const host = editor(true)
    const result = host.open()
    host.trigger.disabled = disabled
    host.dialog().close()
    assert.equal(await result, 'cancelled')
    assert.equal(host.active(), disabled ? host.fallback : host.trigger)
  }
})

test('abort, native cancel, removal and same-turn reattachment retire the dialog and its listeners', async () => {
  for (const cause of ['abort', 'cancel', 'dialog', 'panel', 'reattach']) {
    const host = editor()
    const controller = new AbortController()
    const result = host.open(controller.signal)
    const dialog = host.dialog(), yes = dialog.all('button')[1]
    switch (cause) {
      case 'abort': controller.abort(); break
      case 'cancel': {
        const event = new Event('cancel', { cancelable: true })
        dialog.dispatchEvent(event)
        assert.ok(event.defaultPrevented)
        break
      }
      case 'dialog': dialog.remove(); break
      case 'panel': host.root.remove(); break
      case 'reattach': host.root.remove(); host.drawer.append(host.root); yes.click()
    }
    assert.equal(await result, 'cancelled', cause)
    assert.equal(host.watchers.size, 0)
    assert.equal(host.dialog(), undefined)
    if (host.root.isConnected) assert.equal(host.active(), host.trigger)
    yes.click()
    controller.abort()
  }
})

test('invalid inputs and an already aborted replacement leave a valid request untouched', async () => {
  const host = editor(), other = editor()
  const pending = host.open()
  const dialog = host.dialog()
  for (const patch of [{ label: '  ' }, { trigger: other.input.trigger }, { fallback: other.input.fallback },
    { signal: AbortSignal.abort() }]) {
    assert.equal(await confirmChoice({ ...host.input, ...patch }), 'cancelled')
    assert.equal(host.dialog(), dialog)
  }
  other.root.remove()
  assert.equal(await other.open(), 'cancelled')
  assert.equal(other.dialog(), undefined)
  dialog.all('button')[1].click()
  assert.equal(await pending, 'confirmed')
})

test('a refused modal leaves no dialog or listeners and the next attempt can succeed', async () => {
  const host = editor(), doc = host.root.ownerDocument
  const create = doc.createElement
  doc.createElement = tag => {
    const element = create(tag)
    if (tag === 'dialog') element.showModal = () => { throw new Error('Host unavailable') }
    return element
  }
  assert.equal(await host.open(), 'cancelled')
  assert.equal(host.dialog(), undefined)
  assert.equal(host.watchers.size, 0)
  assert.equal(host.active(), host.trigger)
  doc.createElement = create
  const retry = host.open()
  host.dialog().all('button')[1].click()
  assert.equal(await retry, 'confirmed')
})

test('dialog keys stay local without preventing native keyboard actions', async () => {
  const host = editor()
  const result = host.open()
  const dialog = host.dialog()
  for (const key of ['a', 'Tab', 'Enter']) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key })
    dialog.dispatchEvent(event)
    assert.equal(event.cancelBubble, true)
    assert.equal(event.defaultPrevented, false)
  }
  dialog.dispatchEvent(new Event('cancel'))
  assert.equal(await result, 'cancelled')
})
