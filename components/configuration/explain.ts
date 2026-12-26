import type { resolveSettings } from './resolve.ts'

type Settings = Extract<ReturnType<typeof resolveSettings>, { error: undefined }>
type Level = number | string

/**
 * An external constraint with the authority and revision that set it. Supply named levels in ascending
 * order.
 */
export type Bound = { key: string, by: string, revision: string, min?: Level, max?: Level, order?: readonly string[] }
/** The lower or upper limit that constrained a preference. Sensitive values can be omitted. */
export type Limit = { kind: 'min' | 'max', by: string, revision: string, value?: Level }

const covers = (path: string, key: string) => path === key || key.startsWith(path + '.')

/**
 * Explain which layer supplied a setting and check the tightest applicable limits.
 * Refuse out-of-bounds values without adjusting them. A sensitive path hides the whole enclosing value.
 */
export function explainSetting({ key, settings, bounds, sensitive }:
  { key: string, settings: Settings, bounds: readonly Bound[], sensitive: readonly string[] }) {
  const keys = settings.source.map(origin => origin.key), used = new Set(keys.map(name => name.split('.')[0]))
  // A mistyped rule would silently protect nothing. Skip only packages not in use.
  for (const bound of bounds) {
    if (used.has(bound.key.split('.')[0]) && !keys.includes(bound.key)) return { error: 'invalidRule' as const, key: bound.key }
  }
  for (const path of sensitive) {
    if (used.has(path.split('.')[0]) && !keys.some(name => covers(path, name) || covers(name, path))) return { error: 'invalidRule' as const, key: path }
  }
  const origin = settings.source.find(row => row.key === key)
  if (!origin) return { error: 'unknownKey' as const, key }

  const value = key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)[part], settings.effective)
  // One private field inside a value hides the whole value.
  const hidden = sensitive.some(path => covers(path, key) || covers(key, path))
  const { layer, revision, replaced } = origin
  const about = { key, layer, revision, replaced: replaced.map(row => ({ ...row })), hidden, ...(hidden ? {} : { value: structuredClone(value) }) }

  const own = bounds.filter(bound => bound.key === key), order = own[0]?.order
  // A repeated word would have two places, and could slip under a floor.
  if (order && (!Array.isArray(order) || new Set(order).size !== order.length || order.some(word => typeof word !== 'string' || !word.trim()))) return { error: 'invalidRule' as const, key }
  const rank = (level: unknown) => order ? order.indexOf(level as string) : Number(level)
  const known = (level: unknown) => order ? rank(level) >= 0 : Number.isFinite(level)
  const tightest: { min?: Bound, max?: Bound } = {}
  for (const bound of own) {
    if (JSON.stringify(bound.order) !== JSON.stringify(order) || (bound.min === undefined && bound.max === undefined)) return { error: 'invalidRule' as const, key }
    for (const kind of ['min', 'max'] as const) {
      if (bound[kind] === undefined) continue
      if (!known(bound[kind])) return { error: 'invalidRule' as const, key }
      const now = tightest[kind], step = now ? rank(bound[kind]) - rank(now[kind]) : 0
      if (!now || (kind === 'min' ? step > 0 : step < 0)) tightest[kind] = bound
    }
  }
  const { min, max } = tightest
  const show = (kind: 'min' | 'max', { by, revision, ...bound }: Bound): Limit => ({ kind, by, revision, ...(hidden ? {} : { value: bound[kind] }) })
  const limits = [...(min ? [show('min', min)] : []), ...(max ? [show('max', max)] : [])]
  if (min && max && rank(min.min) > rank(max.max)) return { error: 'conflictingBounds' as const, key, limits }
  // A value that cannot be compared, such as null for no limit, is outside too.
  const broken = limits.filter(({ kind }) => !known(value) || (kind === 'min' ? rank(value) < rank(min!.min) : rank(value) > rank(max!.max)))
  if (broken.length) return { error: 'exceedsLimit' as const, ...about, limits: broken }
  return { error: undefined, ...about, limits }
}
