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
export type Alternative = {
  candidate: string, source: string, channel: string, advice: string, risk: string
}
const leads = ['Bash','TypeScript','Rust','Skill','Native','Existing'] as const
export const roles = {
  Primary: 'Bash command',
  Operation: 'Bash operation',
  Existing: 'Existing Bash entry',
  Shortcut: 'Optional shell shortcut',
  None: 'No Bash needed'
}
type Language = {
  id: string, primary: typeof leads[number], bash: keyof typeof roles,
  why: string, deps: string, test?: string, boundary?: string
}
// Recommendations for the first caller. No adoption, trial or package dependency follows from a label.
export const modes = {
  Own: 'Keep the behavior in Aiur',
  Hybrid: 'Use a tool behind an Aiur decision',
  Delegate: 'Use the existing tool or platform'
}
export const shapes = {
  Separate: 'Keep a separate owner',
  Share: 'Share one implementation',
  Split: 'Separate responsibilities inside the package',
  Defer: 'Defer the extra machinery'
}
export type Review = {
  mode: keyof typeof modes, shape: keyof typeof shapes, peer: string,
  start: string, division: string, change: string, scenario: string, measure: string
}
export const describeLanguage = (l: Language) =>
  l.bash === 'Primary' ? roles.Primary : l.primary + ' · ' + roles[l.bash]
export type Option = {
  language: Language,
  review: Review,
  id: string, route: keyof typeof routes,
  factory: { name: string, url: string, lesson: string },
  tools: [Candidate, Candidate, ...Candidate[]],
  alternative: Alternative,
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
  const l = row.language
  const r = row.review
  assert(r && Object.hasOwn(modes,r.mode) && Object.hasOwn(shapes,r.shape),id+' proposed default')
  assert(/^BO-(?:0[1-9]|[1-6]\d|7[0-8])$/.test(r.peer) && r.peer!==id,id+' adjacent owner')
  for (const v of [r.start,r.division,r.change,r.scenario,r.measure]) {
    phrase(v,20)
    assert(v.length<=270 && !/[`|\[\]{}]|https?:/i.test(v),id+' concise review')
  }
  assert(r.division.includes(r.peer),id+' explain adjacent owner')
  assert.equal(l.id,id,'Language entry out of order')
  assert(leads.includes(l.primary) && Object.hasOwn(roles,l.bash),id+' implementation choice')
  assert.equal(l.primary === 'Bash',l.bash === 'Primary',id+' command owner')
  assert.equal(l.bash === 'Primary',l.boundary !== undefined,id+' updated package ownership')
  assert.equal(l.bash !== 'None',l.test !== undefined,id+' shell failure check')
  for(const value of [l.why,l.deps,l.boundary ?? l.why,l.test ?? l.deps])phrase(value,24)
  assert(Object.hasOwn(routes, row.route), id + ' route')
  assert(['High', 'Medium', 'Low'].includes(row.confidence), id + ' confidence')
  for (const value of [row.inHouse, row.prototype, row.retain, row.exit, row.basis, row.factory.lesson]) phrase(value, 24)
  phrase(row.factory.name)
  link(row.factory.url)
  assert(row.tools.length >= 2, id + ' alternatives')
  for (const field of ['name', 'url'] as const) {
    assert.equal(new Set(row.tools.map(t => t[field])).size, row.tools.length, id + ' duplicate ' + field)
  }
  for (const t of row.tools) {
    phrase(t.name, 1)
    link(t.url)
    phrase(t.fit, 24)
    phrase(t.terms)
  }
  const a = row.alternative
  assert(a, id + ' distribution review')
  link(a.source)
  for (const [field, min, max] of [
    ['candidate', 1, 60], ['channel', 2, 80], ['advice', 24, 270], ['risk', 20, 165]
  ] as const) {
    const text = a[field]
    phrase(text, min)
    assert(text === text.trim() && text.length <= max && !/[`|\[\]{}]|https?:/i.test(text),
      id + ' distribution review ' + field)
  }
  assert.equal(row.route === 'Bridge', !!row.removal, id + ' removal plan')
  if (row.removal) phrase(row.removal.plan, 24)
  for (const d of [row.direct, row.reuse, ...(row.removal ? [row.removal.days] : [])]) {
    assert(Array.isArray(d) && d.length === 2 && d.every(n => typeof n === 'number' && n > 0 &&
      Number.isSafeInteger(n * 2)) && d[1] > d[0], id + ' days')
  }
}

export function loadOptions(root: string): Option[] {
  const languages: Language[] = JSON.parse(readFileSync(resolve(root,location,'languages.json'),'utf8'))
  assert.equal(languages.length,78,'One language decision per component')
  const options = groups.flatMap((group, i) => {
    const rows: Omit<Option,'language'>[] = JSON.parse(readFileSync(resolve(root, location, 'records', group + '.json'), 'utf8'))
    assert.equal(rows.length, 13, group)
    return rows.map((row,j)=>{
      const index = i*13+j
      const option = {...row,language:languages[index]}
      check(option,index)
      return option
    })
  })
  for (const field of ['start','division','change','scenario','measure'] as const)
    assert.equal(new Set(options.map(r=>r.review[field])).size,options.length,'Repeated review '+field)
  return options
}
