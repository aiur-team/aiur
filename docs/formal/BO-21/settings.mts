// The settings of one run in BO-21: which layer wins, what is refused and how it is explained.
const order = ['default', 'profile', 'project', 'run'] as const
type Layer = typeof order[number]
export type Owner = { id: string, fields: Record<string, { default: unknown, valid: (value: unknown) => boolean, last?: Layer }> }
type Values = Record<string, unknown>
export type Bound = { key: string, by: string, min?: number, max?: number }
export type Input = {
  project: string, activeRun: string, nowMs: number, owners: readonly Owner[], profile: Values, projectValues: Values
  run?: { id: string, project: string, endsMs: number, values: Values }, bounds: readonly Bound[]
}
type From = { layer: Layer, value: unknown }
export type Refusal = { error: 'duplicate owner' | 'unknown key' | 'wrong value' | 'locked' | 'outside limit' | 'limits conflict' | 'unknown limit' | 'wrong limit', key: string, by?: string }
export type Settings = { error?: undefined, revision: string, values: Record<string, unknown>
  // Each layer that set a value, in order. The last one counts. The older values are kept here and never explained.
  from: Record<string, From[]>
  // Sections and limits of packages that are not in use. A person can find a misspelled package name here.
  ignored: string[], bounds: readonly Bound[] }
export type Weaker = 'profile beats project' | 'any run' | 'any project' | 'the end still counts' | 'ignore unknown keys' | 'null is absent' | 'check every section' |
  'a run may unlock' | 'no cap' | 'no floor' | 'cut to the cap' | 'check only the winner' | 'inherited names count' | 'hide an unused limit'

const refuse = (error: Refusal['error'], key: string, by?: string): Refusal => ({ error, key, ...(by !== undefined && { by }) })

// The layers in their order. A run preference counts only for its own run and project, and strictly before it ends.
function layersOf({ project, activeRun, nowMs, profile, projectValues, run }: Input, weaker?: Weaker) {
  const applies = run && (run.id === activeRun || weaker === 'any run') && (run.project === project || weaker === 'any project') &&
    (nowMs < run.endsMs || (weaker === 'the end still counts' && nowMs === run.endsMs))
  const layers: [Layer, Values][] = weaker === 'profile beats project' ? [['project', projectValues], ['profile', profile]] : [['profile', profile], ['project', projectValues]]
  if (applies) layers.push(['run', run.values])
  return layers
}

type Merged = { values: Values, from: Settings['from'], late: Refusal[] }
function addDefaults({ id, fields }: Owner, { values, from }: Merged) {
  for (const [name, { default: value, valid }] of Object.entries(fields)) {
    const key = id + '.' + name
    if (!valid(value)) return refuse('wrong value', key, 'default')
    values[key] = value
    from[key] = [{ layer: 'default', value }]
  }
}

function addSection({ id, fields }: Owner, layer: Layer, section: unknown, { values, from, late }: Merged, weaker?: Weaker) {
  if (section === undefined) return
  if (section === null || typeof section !== 'object' || Array.isArray(section)) return refuse('wrong value', id, layer)
  for (const [name, value] of Object.entries(section)) {
    const key = id + '.' + name
    // A name such as "constructor" exists on every object, so only own names count.
    if (!Object.hasOwn(fields, name)) {
      if (weaker === 'inherited names count' && name in fields) continue
      if (weaker === 'ignore unknown keys') continue
      return refuse('unknown key', key, layer)
    }
    if (value === null && weaker === 'null is absent') continue
    if (order.indexOf(layer) > order.indexOf(fields[name].last ?? 'run') && weaker !== 'a run may unlock') return refuse('locked', key, layer)
    if (!fields[name].valid(value)) {
      if (weaker !== 'check only the winner') return refuse('wrong value', key, layer)
      late.push(refuse('wrong value', key, layer))
    }
    values[key] = value
    from[key].push({ layer, value })
  }
}

function checkBounds(bounds: readonly Bound[], values: Values, used: ReadonlySet<string>, weaker?: Weaker) {
  for (const { key, by, min, max } of bounds) {
    const value = values[key], low = min ?? -Infinity, high = max ?? Infinity
    // A misspelled limit would protect nothing. A limit of an unused package is listed as ignored.
    if (!Object.hasOwn(values, key)) {
      if (used.has(key.split('.')[0])) return refuse('unknown limit', key, by)
      continue
    }
    if ((min === undefined && max === undefined) || Number.isNaN(low) || Number.isNaN(high)) return refuse('wrong limit', key, by)
    if (bounds.some(other => other.key === key && (other.max ?? Infinity) < low)) return refuse('limits conflict', key, by)
    if (typeof value === 'number' && value > high && weaker === 'cut to the cap') { values[key] = max; continue }
    if (typeof value !== 'number' || (value < low && weaker !== 'no floor') || (value > high && weaker !== 'no cap')) return refuse('outside limit', key, by)
  }
}

/** The settings of one run with the source of each value, or the first thing that is wrong. */
export function resolve(input: Input, weaker?: Weaker): Settings | Refusal {
  const { project, owners, bounds } = input, layers = layersOf(input, weaker)
  const merged: Merged = { values: {}, from: {}, late: [] }, used = new Set<string>()
  for (const owner of owners) {
    if (used.has(owner.id)) return refuse('duplicate owner', owner.id)
    used.add(owner.id)
    const wrong = addDefaults(owner, merged)
    if (wrong) return wrong
    for (const [layer, all] of layers) {
      const refused = addSection(owner, layer, Object.hasOwn(all, owner.id) ? all[owner.id] : undefined, merged, weaker)
      if (refused) return refused
    }
  }
  const { values, from, late } = merged, lost = late.find(({ key, by }) => from[key].at(-1)!.layer === by)
  if (lost) return lost
  const sections = [...new Set(layers.flatMap(([, all]) => Object.keys(all)))].filter(id => !used.has(id)).sort()
  const unused = [...new Set(bounds.map(({ key }) => key))].filter(key => !used.has(key.split('.')[0])).sort()
  const ignored = weaker === 'hide an unused limit' ? sections : [...sections, ...unused]
  if (weaker === 'check every section' && sections.some(id => layers.some(([, all]) => all[id] === 'broken'))) return refuse('wrong value', sections[0])
  const outside = checkBounds(bounds, values, used, weaker)
  if (outside) return outside
  // The defaults are part of the revision. The layer that a value came from is not.
  const revision = JSON.stringify([project, Object.keys(values).sort().map(key => [key, values[key]])])
  return { revision, values, from, ignored, bounds }
}

/** Where one value came from and which limits apply. A hidden key shows no value and no limit. */
export function explain(settings: Settings, key: string, hidden: ReadonlySet<string>, weaker?: 'show the replaced value' | 'show the limit') {
  if (!Object.hasOwn(settings.values, key)) return { error: 'unknown key' as const, key }
  const layers = settings.from[key], secret = hidden.has(key)
  const limitedBy = settings.bounds.filter(bound => bound.key === key).map(({ by, min, max }) => ({ by, ...((!secret || weaker === 'show the limit') && { min, max }) }))
  return { key, layer: layers.at(-1)!.layer, replaced: layers.slice(0, -1).map(({ layer }) => layer), limitedBy,
    ...(secret ? { hidden: true, ...(weaker === 'show the replaced value' && { was: layers.at(-2)?.value }) } : { value: settings.values[key] }) }
}
