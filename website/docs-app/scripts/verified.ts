import claims from '../components/verified/claims.json' with { type: 'json' }
import code from '../components/verified/code.json' with { type: 'json' }
import snapshot from '../components/verified/run.json' with { type: 'json' }

type Directory = {
  groups: readonly { name: string; slug: string; family: string; icon: string; members: readonly string[] }[]
  rows: readonly { id: string; name: string; slug: string }[]
}
type Result = { passed: number; sha256: string; line: number; rules: string[] }
type Snapshot = Omit<typeof snapshot, 'results' | 'counts'> & {
  results: Record<string, Result>
  counts: Record<string, { id: string; cases: number }>
}
export const comparisons = code
export const evidence: Snapshot = snapshot
const handoffNames = ['Dispatch', 'Resume', 'Landing']
const examples: Record<string, string> = {
  tickets: 'BO-03', priorities: 'BO-40', workflows: 'BO-19', gateway: 'BO-38',
  review: 'BO-14', release: 'BO-57', tests: 'BO-77', terminal: 'BO-65', setup: 'BO-54'
}
const text: Record<string, string[]> = claims
const positive = (n: number) => Number.isSafeInteger(n) && n > 0

/** Join the reviewed run with the public directory. Fail publication on missing or unassigned models. */
export function coverage(directory: Directory, run = evidence, fixtures = comparisons) {
  const link = 'https://github.com/aiur-team/aiur/'
  const source = link + 'blob/' + run.revision + '/docs/formal/'
  if (!/^[a-f0-9]{40}$/.test(run.revision) || !/^v\d+\.\d+\.\d+$/.test(run.node)
    || !/^\d{4}-\d\d-\d\d$/.test(run.checked) || new Date(run.checked).toISOString().slice(0,10) !== run.checked)
    throw Error('Invalid model snapshot')
  const names = new Map(directory.rows.map(r => [r.id, r.name]))
  const publicRule = (s: string) => s.replace(/\bBO-\d+\b/g, id => {
    const name = names.get(id)
    if (!name) throw Error('Unknown model reference ' + id)
    return name
  })
  const sources = new Set<string>()
  if (run.revision !== fixtures.revision) throw Error('Different revisions for models and code')
  for (const { id, source, line, cases, rule } of fixtures.comparisons) {
    const key = source + '#' + line
    if (!run.results[id] || handoffNames.includes(id) || !positive(line) || !positive(cases) || !rule.trim()
      || !/^[a-z0-9-]+\/(src|test)\/[a-z0-9-]+\.test\.m?ts$/.test(source) || sources.has(key))
      throw Error('Invalid code comparison for ' + id)
    const count = run.counts[key]
    if (count?.id !== id || count.cases !== cases) throw Error('Code comparison changed for ' + id)
    sources.add(key)
  }
  if (sources.size !== Object.keys(run.counts).length) throw Error('Missing code comparison')
  const visited = new Set<string>()
  function checked(id: string, name: string, flow = false) {
    const result = run.results[id]
    if (!result || !positive(result.passed) || !positive(result.line) || !/^[a-f0-9]{64}$/.test(result.sha256)
      || !Array.isArray(result.rules) || !result.rules.length || result.rules.some(s => typeof s !== 'string' || !s.trim())
      || !/^(BO-\d+|[A-Z][A-Za-z]+)$/.test(id) || visited.has(id) || text[id]?.length !== 2
      || !text[id].every(v => typeof v === 'string' && v.trim()))
      throw Error('Invalid or duplicate check for ' + id)
    visited.add(id)
    const [rule, scope] = text[id]
    const url = source + (flow ? 'flows/' : '') + id + '.mts#L' + result.line
    const comparisons = fixtures.comparisons.filter(f => f.id === id).map(f => ({
      ...f, url: link + 'blob/' + run.revision + '/components/' + f.source + '#L' + f.line
    }))
    return { id, name, rule, scope, url, comparisons, ...result, rules: result.rules.map(publicRule) }
  }
  const bySlug = new Map(directory.rows.map(row => [row.slug, row]))
  const components = directory.groups.map(group => {
    const models = group.members.map(slug => {
      const row = bySlug.get(slug)
      if (!row) throw Error('Unknown component ' + slug)
      return checked(row.id, row.name)
    })
    // Login Profiles extends the registry outside the original ticket graph.
    if (group.slug === 'models') models.push(checked('BO-79', 'Login Profiles'))
    if (!models.length) models.push(checked(group.name, group.name))
    const example = examples[group.slug]
    const lead = example ? models.find(m => m.id === example) : models[0]
    if (!lead) throw Error('Unknown example for ' + group.slug)
    const codeCases = models.flatMap(m => m.comparisons).reduce((sum, c) => sum + c.cases, 0)
    return { ...group, models, lead, codeCases, passed: models.reduce((sum, m) => sum + m.passed, 0) }
  })
  const handoffs = handoffNames.map(name => {
    const lead = checked(name, name, true)
    return { name, slug: name.toLowerCase(), models: [lead], lead, codeCases: 0, passed: lead.passed }
  })
  for (const entries of [text, run.results])
    if (Object.keys(entries).length !== visited.size) throw Error('Unexpected model or claim')
  return { components, handoffs, revisionUrl: link + 'tree/' + run.revision + '/docs/formal' }
}

export type Entry = ReturnType<typeof coverage>['components'][number]

type Model = Entry['models'][number]

function findRule(model: Model, term: string) {
  const contains = (s: string) => s.toLowerCase().includes(term)
  if ([model.name, model.id, model.rule, model.scope].some(contains)) return model.rule
  return model.comparisons.find(c => contains(c.rule))?.rule ?? model.rules.find(contains)
}

export function matches(row: Pick<Entry, 'name' | 'models'>, query: string) {
  const term = query.trim().toLowerCase()
  return row.name.toLowerCase().includes(term) || row.models.some(m => findRule(m, term))
}

/** Show the rule that matched, including further models in the same component. */
export function matchingRule(row: Pick<Entry, 'name' | 'models' | 'lead'>, query: string) {
  const term = query.trim().toLowerCase()
  if (!row.name.toLowerCase().includes(term)) {
    for (const model of row.models) {
      const rule = findRule(model, term)
      if (rule) return { id: model.id, rule }
    }
  }
  return row.lead
}
