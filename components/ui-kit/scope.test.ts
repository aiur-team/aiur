import assert from 'node:assert/strict'
import test from 'node:test'
import { scopeControls } from './scope.ts'

const theme = 'data-theme'
const marker = 'data-aiur-controls'
const accent = '--aiur-color-accent'
const focus = '--aiur-color-focus'

function panel(ownerDocument = { documentElement: {}, body: {} }) {
  const attributes = new Map<string, string>()
  const properties = new Map<string, [string, string]>()
  const writes: string[] = []
  const root = {
    ownerDocument,
    getAttribute(name: string) { return attributes.get(name) ?? null },
    setAttribute(name: string, value: string) {
      writes.push(name)
      attributes.set(name, value)
    },
    removeAttribute(name: string) {
      writes.push(name)
      attributes.delete(name)
    },
    style: {
      get length() { return properties.size },
      item(index: number) { return [...properties.keys()][index] ?? '' },
      getPropertyValue(name: string) { return properties.get(name)?.[0] ?? '' },
      getPropertyPriority(name: string) { return properties.get(name)?.[1] ?? '' },
      setProperty(name: string, value: string, priority = '') {
        writes.push(name)
        if (value === '') properties.delete(name)
        else properties.set(name, [value.trim(), priority])
      },
      removeProperty(name: string) {
        writes.push(name)
        properties.delete(name)
      },
    },
  }
  return { root, attributes, properties, writes }
}

test('a dark dashboard and a light editor can change independently without a redundant write', () => {
  const document = { documentElement: { theme: 'light' }, body: {} }
  const left = panel(document)
  const right = panel(document)
  const dashboard = scopeControls({ root: left.root, theme: 'dark', tokens: { [accent]: '#2f86ff' } })
  const editor = scopeControls({ root: right.root, theme: 'light' })
  assert.ok(typeof dashboard !== 'string' && typeof editor !== 'string')
  assert.equal(left.attributes.get(theme), 'dark')
  assert.equal(left.attributes.has(marker), true)
  assert.equal(right.attributes.get(theme), 'light')
  assert.deepEqual(left.properties.get(accent), ['#2f86ff', ''])

  right.writes.length = 0
  editor.setTheme('inherit')
  editor.setTheme('inherit')
  assert.deepEqual(right.writes, [theme])
  assert.equal(left.attributes.get(theme), 'dark')
  assert.equal(document.documentElement.theme, 'light')
  dashboard.dispose()
  assert.equal(right.attributes.get(theme), 'inherit')
  editor.dispose()
  assert.deepEqual([left.attributes.size, left.properties.size, right.attributes.size], [0, 0, 0])
})

type Input = Parameters<typeof scopeControls>[0]

function mounted(input: Input) {
  const controls = scopeControls(input)
  assert.ok(typeof controls !== 'string')
  return controls
}

test('a valid accent followed by an unknown token fails before any attribute or style changes', () => {
  const { root, attributes, properties, writes } = panel()
  attributes.set(theme, 'light')
  properties.set(accent, ['red', 'important'])
  for (const name of ['--aiur-unknown', 'color', '--aiur-color-Focus', 'constructor', '__proto__']) {
    const tokens = { [accent]: 'blue', [name]: 'pink' }
    assert.equal(scopeControls({ root, theme: 'dark', tokens }), 'invalidToken')
  }
  assert.deepEqual(writes, [])
  assert.deepEqual([...attributes], [[theme, 'light']])
  assert.deepEqual([...properties], [[accent, ['red', 'important']]])
})

test('disposal restores exact inline priorities, missing tokens and the original marker', () => {
  const { root, attributes, properties, writes } = panel()
  attributes.set(marker, 'host-marker')
  attributes.set(theme, 'sepia')
  properties.set(accent, ['var(--brand)', 'important'])
  const controls = mounted({ root, theme: 'light', tokens: { [accent]: '#1f57c4', [focus]: 'green' } })
  assert.equal(attributes.get(marker), 'host-marker')
  assert.deepEqual(properties.get(accent), ['#1f57c4', 'important'])
  assert.deepEqual(properties.get(focus), ['green', ''])
  controls.setTheme('dark')
  controls.dispose()
  assert.deepEqual([...properties], [[accent, ['var(--brand)', 'important']]])
  assert.deepEqual([...attributes], [[marker, 'host-marker'], [theme, 'sepia']])
  writes.length = 0
  controls.setTheme('light')
  controls.dispose()
  assert.deepEqual(writes, [])
})

test('focus-only patches preserve accent and share the original snapshot until disposal', () => {
  const { root, attributes, properties, writes } = panel()
  attributes.set(theme, 'dark')
  properties.set(accent, ['blue', ''])
  const render = (value: string) => mounted({ root, theme: 'dark', tokens: { [focus]: value } })
  render('red')
  assert.deepEqual(properties.get(focus), ['red', ''])
  writes.length = 0
  render('red')
  assert.deepEqual(writes, [])
  const controls = render('green')
  assert.deepEqual(writes, [focus])
  assert.equal(properties.get(focus)?.[0], 'green')
  assert.equal(scopeControls({ root, theme: 'light', tokens: { [focus]: 'red', other: 'pink' } }), 'invalidToken')
  assert.deepEqual(writes, [focus])
  controls.dispose()
  assert.deepEqual([...properties], [[accent, ['blue', '']]])
  assert.deepEqual([...attributes], [[theme, 'dark']])
})

test('host changes to theme, priority and other properties survive a later disposal', () => {
  const { root, attributes, properties, writes } = panel()
  const controls = mounted({ root, theme: 'dark', tokens: { [accent]: 'blue', [focus]: 'green' } })
  root.setAttribute(theme, 'host-theme')
  root.setAttribute(marker, 'host')
  root.setAttribute('role', 'region')
  root.style.setProperty(accent, 'blue', 'important')
  root.style.removeProperty(focus)
  root.style.setProperty('padding', '10px')
  writes.length = 0
  controls.dispose()
  assert.deepEqual(writes, [])
  assert.deepEqual([...properties], [[accent, ['blue', 'important']], ['padding', ['10px', '']]])
  assert.equal(attributes.get(theme), 'host-theme')
  assert.equal(attributes.get('role'), 'region')
})

test('reapplying after a host edit restores the newer host value and a stale controller cannot undo a remount', () => {
  const { root, attributes, properties, writes } = panel()
  const initial = mounted({ root, theme: 'dark', tokens: { [focus]: 'green' } })
  root.setAttribute(theme, 'host')
  root.style.setProperty(focus, 'pink', 'important')
  const updated = mounted({ root, theme: 'inherit', tokens: { [focus]: 'red' } })
  updated.dispose()
  assert.equal(attributes.get(theme), 'host')
  assert.deepEqual(properties.get(focus), ['pink', 'important'])
  const next = mounted({ root, theme: 'light' })
  writes.length = 0
  initial.setTheme('inherit')
  updated.dispose()
  assert.deepEqual(writes, [])
  assert.equal(attributes.get(theme), 'light')
  next.dispose()
})

test('document-wide, missing and malformed roots are refused without writes', () => {
  const document = { documentElement: {}, body: {} }
  const html = panel(document)
  const body = panel(document)
  document.documentElement = html.root
  document.body = body.root
  for (const root of [null, html.root, body.root, {}, { ...body.root, style: {} }]) {
    assert.equal(scopeControls({ root: root as Input['root'], theme: 'dark' }), 'invalidRoot')
  }
  assert.deepEqual([html.writes, body.writes], [[], []])
})

test('malformed settings and stale external token maps cannot redirect a write', () => {
  const { root, properties, writes } = panel()
  const invalid = [null, [], { [accent]: 42 }, { [accent]: '  ' }, { [Symbol('bad')]: 'red' }]
  for (const tokens of invalid) {
    assert.equal(scopeControls({ root, theme: 'dark', tokens: tokens as Input['tokens'] }), 'invalidToken')
  }
  assert.equal(scopeControls({ root, theme: 'system' as Input['theme'] }), 'invalidToken')
  assert.deepEqual(writes, [])
  const tokens: Record<string, string> = { [accent]: 'red' }
  const instance = mounted({ root, theme: 'light', tokens })
  root.style.setProperty('padding', '2px')
  delete tokens[accent]
  tokens.padding = '4px'
  instance.dispose()
  assert.deepEqual([...properties], [['padding', ['2px', '']]])
})

test('an empty style attribute set by the host is still the host’s after disposal', () => {
  const { root, attributes, writes } = panel()
  const controls = mounted({ root, theme: 'dark', tokens: { [focus]: 'green' } })
  root.style.removeProperty(focus)
  root.setAttribute('style', '')
  writes.length = 0
  controls.dispose()
  assert.equal(attributes.get('style'), '')
  assert.ok(!writes.includes('style'))
})

test('an explicitly empty custom property remains present with its original priority', () => {
  for (const priority of ['', 'important']) {
    const { root, properties } = panel()
    properties.set('padding', ['2px', ''])
    properties.set(accent, ['', priority])
    const controls = mounted({ root, theme: 'dark', tokens: { [accent]: 'blue', [focus]: 'green' } })
    controls.dispose()
    assert.deepEqual([...properties], [['padding', ['2px', '']], [accent, ['', priority]]])
  }
})

test('an unsupported token container cannot turn a rejected override into a theme change', () => {
  const { root, writes } = panel()
  for (const tokens of [new Map([['--invalid', 'pink']]), Object.create({ '--invalid': 'pink' })]) {
    assert.equal(scopeControls({ root, theme: 'light', tokens }), 'invalidToken')
  }
  assert.deepEqual(writes, [])
})

test('two embedded panels keep independent values through 96 mount, reapply and dispose cases', () => {
  const accents = [undefined, ['green', 'important'], ['blue', 'important'], ['green', '']] as const
  let count = 0
  for (const prior of [undefined, 'light', 'dark', 'inherit']) {
    for (const choice of ['dark', 'light', 'inherit'] as const) {
      for (const previous of accents) for (const side of [0, 1]) {
        const document = { documentElement: { theme: 'light' }, body: {} }
        const pair = [panel(document), panel(document)]
        const current = pair[side]
        const sibling = pair[1 - side]
        const other = mounted({ root: sibling.root, theme: 'dark', tokens: { [accent]: 'red' } })
        sibling.writes.length = 0
        if (prior) current.attributes.set(theme, prior)
        if (previous) current.properties.set(accent, [...previous])
        const request = { root: current.root, theme: choice, tokens: { [accent]: 'blue' } }
        const controls = mounted(request)
        assert.equal(current.attributes.get(theme), choice)
        assert.deepEqual(current.properties.get(accent), ['blue', previous?.[1] ?? ''])
        current.writes.length = 0
        mounted(request)
        assert.deepEqual(current.writes, [])
        controls.dispose()
        assert.deepEqual([...current.attributes], prior ? [[theme, prior]] : [])
        assert.deepEqual([...current.properties], previous ? [[accent, previous]] : [])
        assert.deepEqual(sibling.writes, [])
        assert.equal(sibling.attributes.get(theme), 'dark')
        assert.deepEqual(sibling.properties.get(accent), ['red', ''])
        assert.equal(document.documentElement.theme, 'light')
        other.dispose()
        count++
      }
    }
  }
  assert.equal(count, 96)
})
