import { createHash } from 'node:crypto'

const layers = ['default', 'profile', 'project', 'run'] as const
type LayerName = typeof layers[number]
type Values = Record<string, unknown>

/**
 * Package settings keyed by dotted name. Each field declares its default, validator and last permitted
 * override layer.
 */
export type Owner = {
  id: string, revision: string
  fields: Record<string, { default: unknown, valid: (value: unknown) => boolean, last?: LayerName }>
}
/** Values supplied together at a single configuration revision. */
export type Layer = { revision: string, values: Values }
/** Package defaults, profile and project settings plus any time-limited override for the active run. */
export type Input = {
  project: string
  // Only the packages in use. Settings of any other package stay unread.
  owners: readonly Owner[]
  profile: Layer
  // Read this from the trusted target branch, never from the change under review.
  projectValues: Layer
  activeRun: string, nowMs: number
  // The host takes this from the confirmed preferences of the signed-in user, for
  // this project and area, and selects it again on every use. After a reset it
  // passes none. This function sees no user and cannot check that choice.
  run?: Layer & { id: string, project: string, expiresMs: number }
}
/** The winning setting and the revisions it replaced, in resolution order. */
export type Origin = { key: string, layer: LayerName, revision: string, replaced: { layer: LayerName, revision: string }[] }
type Refusal = { error: 'duplicateOwner' | 'invalidSchema' | 'invalidKey' | 'invalidValue' | 'lockedKey', key: string, layer: LayerName }

const plain = (value: unknown): value is Values => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value))
// One spelling per setting, and no name that every object already has.
const name = (part: string) => /^[A-Za-z][\w-]*$/.test(part) && !(part in Object.prototype)

// Find the first value that JSON cannot hold, such as NaN, a date or a loop.
// Two different values could otherwise share one revision.
function notJson(value: unknown, path: string, depth = 0): string | undefined {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return
  // Array.from turns a hole into undefined, which is refused.
  const items = Array.isArray(value) ? Array.from(value) : plain(value) ? value : undefined
  if (!items || depth > 32) return path
  for (const [key, item] of Object.entries(items)) {
    const found = notJson(item, path + '.' + key, depth + 1)
    if (found) return found
  }
}
function copy(value: unknown) {
  try { return structuredClone(value) } catch { /* A function, for example. */ }
}
const stable = (value: unknown) => JSON.stringify(value, (_, item) =>
  plain(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : 1)) : item)

/**
 * Resolve enabled package defaults, profile, project and any matching unexpired run settings.
 * Return the effective revision and per-key origins without changing the stored layers.
 * A refusal names the key and layer. Keep the previous settings in use.
 */
export function resolveSettings({ project, owners, profile, projectValues, activeRun, run, nowMs }: Input) {
  const runApplied = run !== undefined && run.id === activeRun && run.project === project && nowMs < run.expiresMs
  const sources: [LayerName, Layer][] = [['profile', profile], ['project', projectValues], ...(runApplied ? [['run', run] as [LayerName, Layer]] : [])]
  const effective: Record<string, Values> = {}, source: Origin[] = [], rows: [string, unknown][] = []
  const enabled = new Set<string>()
  for (const [layer, { values }] of sources) if (!plain(values)) return { error: 'invalidValue', key: layer, layer } as Refusal

  for (const { id, revision, fields } of owners) {
    const refuse = (error: Refusal['error'], path: string, layer: LayerName): Refusal => ({ error, key: path ? id + '.' + path : id, layer })
    if (enabled.has(id)) return refuse('duplicateOwner', '', 'default')
    if (!name(id)) return refuse('invalidSchema', '', 'default')
    enabled.add(id)
    const paths = Object.keys(fields).sort(), won = new Map<string, { value: unknown, origin: Origin }>()
    const parent = (path: string) => paths.some(other => other.startsWith(path + '.'))

    function put(path: string, value: unknown, layer: LayerName, from: string): Refusal | undefined {
      const { valid, last = 'run' } = fields[path], before = won.get(path)?.origin
      if (layers.indexOf(layer) > layers.indexOf(last)) return refuse('lockedKey', path, layer)
      if (!valid(value)) return refuse('invalidValue', path, layer)
      won.set(path, { value, origin: { key: id + '.' + path, layer, revision: from,
        replaced: before ? [...before.replaced, { layer: before.layer, revision: before.revision }] : [] } })
    }
    function read(values: unknown, prefix: string, layer: LayerName, from: string): Refusal | undefined {
      if (!plain(values)) return refuse('invalidKey', prefix.slice(0, -1), layer)
      for (const [part, value] of Object.entries(values)) {
        // A dotted name would let one setting be written in two ways.
        const path = prefix + part, known = !part.includes('.')
        const failed = known && Object.hasOwn(fields, path) ? put(path, value, layer, from) :
          known && parent(path) ? read(value, path + '.', layer, from) : refuse('invalidKey', path, layer)
        if (failed) return failed
      }
    }

    for (const path of paths) {
      if (parent(path) || !path.split('.').every(name)) return refuse('invalidSchema', path, 'default')
      const value = copy(fields[path].default)
      const failed = notJson(value, path) ? refuse('invalidValue', path, 'default') : put(path, value, 'default', revision)
      if (failed) return failed
    }
    for (const [layer, { revision: from, values }] of sources) {
      if (!Object.hasOwn(values, id)) continue
      const section = copy(values[id]), bad = notJson(section, id)
      const failed = bad ? { error: 'invalidValue', key: bad, layer } as Refusal : read(section, '', layer, from)
      if (failed) return failed
    }

    const options: Values = effective[id] = {}
    for (const path of paths) {
      const { value, origin } = won.get(path)!, parts = path.split('.'), last = parts.pop()!
      let at = options
      for (const part of parts) at = (at[part] ??= {}) as Values
      at[last] = value
      source.push(origin)
      rows.push([origin.key, value])
    }
  }

  rows.sort(([a], [b]) => a < b ? -1 : 1)
  return {
    error: undefined, effective, source, runApplied,
    // Owner defaults count. An unused section or a new file revision alone does not.
    revision: createHash('sha256').update(stable([project, rows])).digest('hex'),
    ignored: [...new Set(sources.flatMap(([, { values }]) => Object.keys(values)))].filter(id => !enabled.has(id)).sort(),
  }
}
