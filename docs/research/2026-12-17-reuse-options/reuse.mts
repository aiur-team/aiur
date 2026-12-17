// Shared validation for the repository report and VitePress component guides.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const location = 'docs/research/2026-12-17-reuse-options'
export const groups = ['01-13', '14-26', '27-39', '40-52', '53-65', '66-78']
export const routes = {
  Adopt: 'Use the tool directly for this task',
  Wrap: 'Keep a narrow adapter',
  Bridge: 'Prototype with a replaceable dependency',
  Native: 'Use an existing platform operation',
  Keep: 'Keep the Aiur implementation or guide',
  Build: 'Implement only the missing rule'
}

type Days = [number, number]
type Candidate = { name: string, url: string, terms: string, fit: string }
export type Option = {
  id: string, route: keyof typeof routes,
  factory: { name: string, url: string, lesson: string },
  tools: [Candidate, Candidate],
  inHouse: string, prototype: string, retain: string, exit: string,
  removal?: { days: Days, plan: string },
  direct: Days, reuse: Days, confidence: 'Low' | 'Medium' | 'High', basis: string
}

// These are paired planning scenarios. Never sum them across overlapping owners.
export const delta = (r: Option): Days => [r.direct[0] - r.reuse[0], r.direct[1] - r.reuse[1]]
export const range = (d: Days) => d.join('–')
const signed = (x: number) => x > 0 ? '+' + x : String(x)
export const change = (r: Option) => delta(r).map(signed).join(' / ')

export function check(row: Option, index: number) {
  const id = 'BO-' + String(index + 1).padStart(2, '0')
  assert.equal(row.id, id, 'Missing, duplicate or misplaced record at ' + id)
  const phrase = (v: string, minimum = 2) => {
    assert(typeof v === 'string' && v.trim().length >= minimum &&
      !/[\r\n\u0000<>]|\{\{|chatgpt\.com\/c\/|chatgpt\.site|\bTODO\b/i.test(v), id + ' text')
  }
  const link = (v: string) => {
    phrase(v)
    const u = new URL(v)
    assert(u.protocol === 'https:' && !u.username && !u.password && !/[\s"\\]/.test(v), id + ' source')
  }
  assert(Object.hasOwn(routes, row.route), id + ' route')
  assert(['High', 'Medium', 'Low'].includes(row.confidence), id + ' confidence')
  for (const value of [row.inHouse, row.prototype, row.retain, row.exit, row.basis, row.factory.lesson]) phrase(value, 24)
  phrase(row.factory.name)
  link(row.factory.url)
  assert.equal(row.tools.length, 2, id)
  assert.equal(new Set(row.tools.map(t => t.url)).size, 2, id + ' alternatives')
  for (const t of row.tools) {
    phrase(t.name, 1)
    link(t.url)
    phrase(t.fit, 24)
    phrase(t.terms)
  }
  assert.equal(row.route === 'Bridge', !!row.removal, id + ' removal plan')
  if (row.removal) phrase(row.removal.plan, 24)
  for (const d of [row.direct, row.reuse, ...(row.removal ? [row.removal.days] : [])]) {
    assert(Array.isArray(d) && d.length === 2 && d.every(n => typeof n === 'number' && n > 0 &&
      Number.isSafeInteger(n * 2)) && d[1] > d[0], id + ' days')
  }
}

export function loadOptions(root: string): Option[] {
  return groups.flatMap((group, i) => {
    const rows: Option[] = JSON.parse(readFileSync(resolve(root, location, 'records', group + '.json'), 'utf8'))
    assert.equal(rows.length, 13, group)
    rows.forEach((r, j) => check(r, i * 13 + j))
    return rows
  })
}
