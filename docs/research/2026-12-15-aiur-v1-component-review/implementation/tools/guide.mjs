// One reviewed example per proposed component. Used by pack.mts and the site build only.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const key = /^[a-z][a-z0-9_]*$/
const path = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/
const label = /^[a-z0-9]+(-[a-z0-9]+)*$/
const reserved = /^(?:y|n|yes|no|true|false|on|off|null|constructor|prototype)$/i
const words = /^[a-zA-Z][a-zA-Z0-9_/-]*$/
const text = (id, value, max) => {
  assert.equal(typeof value, 'string', id)
  assert(value === value.trim() && value && value.length <= max, id + ' · ' + value)
  assert.doesNotMatch(value, /[\n\r<>·;]|\b(?:BO|V1)-\d+|#\d{3,}|https?:|\/Users\/|\/workspace\/|chatgpt\./i, id)
}
const valueText = v => {
  if (Array.isArray(v)) return JSON.stringify(v)
  if (typeof v === 'string' && words.test(v) && !reserved.test(v)) return v
  return JSON.stringify(v)
}

// Dotted paths become nested YAML. Quote ambiguous scalars so strings stay strings.
export function configExample(config) {
  if (config === null) return ''
  const { section, entries } = config
  assert(key.test(section) && !reserved.test(section), 'Invalid section ' + section)
  assert(Array.isArray(entries) && entries.length, section)
  const tree = new Map()
  for (const entry of entries) {
    assert.equal(entry.length, 3, section)
    const [name, value, help] = entry
    text(section, help, 130)
    assert(path.test(name), name)
    const keys = name.split('.')
    assert(keys.every(k => !reserved.test(k)), name)
    if (typeof value === 'string') text(name, value, 125)
    else if (Array.isArray(value)) value.forEach(v => text(name, v, 100))
    else assert(Number.isFinite(value) || typeof value === 'boolean', name)
    let target = tree
    const field = keys.pop()
    for (const k of keys) {
      if (!target.has(k)) target.set(k, new Map())
      target = target.get(k)
      assert(target instanceof Map, 'Conflicting path ' + name)
    }
    assert(!target.has(field), 'Duplicate or conflicting key ' + name)
    target.set(field, value)
  }
  const lines = [section + ':']
  function write(node, indent) {
    for (const [k, v] of node) {
      const prefix = indent + k + ':'
      if (v instanceof Map) {
        lines.push(prefix)
        write(v, indent + '  ')
      } else lines.push(prefix + ' ' + valueText(v))
    }
  }
  write(tree, '  ')
  return lines.join('\n')
}

export function checkGuide(g) {
  const { id, features, judgment, rules, diagram, example, recovery, config } = g
  assert.match(id, /^BO-\d\d$/)
  assert.equal(features.length, 3, id)
  assert.equal(new Set(features.map(([title]) => title)).size, 3, id)
  for (const pair of features) {
    assert.equal(pair.length, 2, id)
    text(id, pair[0], 34)
    text(id, pair[1], 108)
  }
  for (const group of [judgment, rules]) {
    assert(Array.isArray(group) && group.length <= 3, id)
    group.forEach(item => text(id, item, 38))
  }
  assert(judgment.length + rules.length, id)
  for (const pair of [example, recovery]) {
    assert.equal(pair.length, 2, id)
    pair.forEach(s => text(id, s, 130))
  }
  const { input, center, work, signal, recipient, outputs } = diagram
  text(id, center, 14)
  assert.equal(Boolean(signal), Boolean(recipient), id + ' signal needs a destination')
  assert(outputs.length >= 1 && outputs.length <= 3, id)
  const names = new Set([center])
  function node(pair, max) {
    assert(Array.isArray(pair) && pair.length === 2, id)
    assert.match(pair[0], label, id)
    text(id, pair[1], max)
    assert(!names.has(pair[1]), id + ' repeated label ' + pair[1])
    names.add(pair[1])
  }
  node(input, 14)
  if (work) node(work, 16)
  if (signal) { node(signal, 16); node(recipient, 18) }
  outputs.forEach(output => node(output, 16))
  configExample(config)
}

export function readGuides(root) {
  const dir = join(root, 'guides')
  const rows = new Map()
  const sections = new Set()
  for (const file of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    for (const g of JSON.parse(readFileSync(join(dir, file), 'utf8'))) {
      checkGuide(g)
      assert(!rows.has(g.id), 'Duplicate guide ' + g.id)
      rows.set(g.id, g)
      if (g.config) {
        assert(!sections.has(g.config.section), 'Two owners of ' + g.config.section)
        sections.add(g.config.section)
      }
    }
  }
  assert.equal(rows.size, 78, 'Expected one guide per component')
  return rows
}

export function guideMarkdown({ features, config, recovery, judgment, rules }) {
  const decisions = [
    judgment.length && '**Judgment**\n\n- ' + judgment.join('\n- '),
    rules.length && '**Code**\n\n- ' + rules.join('\n- ')
  ].filter(Boolean)
  const options = config ? [
    'Proposed [project settings](../guides/README.md) for this component. Values illustrate one choice.',
    '```yaml\n' + configExample(config) + '\n```',
    config.entries.map(([key, , help]) => '- `' + key + '` — ' + help).join('\n')
  ] : ['Use caller inputs directly. No saved settings.']
  return [
    '### Features',
    features.map(([action, detail]) => '- **' + action + '** — ' + detail).join('\n'),
    ...decisions,
    '**' + recovery[0] + '** — ' + recovery[1],
    '### Configuration',
    ...options
  ].join('\n\n')
}
