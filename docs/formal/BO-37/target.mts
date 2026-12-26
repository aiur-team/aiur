export type Entry = { host: string, instance: string, project: string }
export type Ask = { host: string, change: boolean, instance?: string, project?: string, bound?: string, folder?: string }
export type WeakerTarget = 'the folder names the target' | 'one match is enough for a change' | 'ignore the project name' | 'ignore the host' | 'list hidden projects' | 'the first match wins'

/** The instance that is meant. A hidden project looks like an unknown one. */
export function target(registry: readonly Entry[], ask: Ask, scope: readonly string[], weaker?: WeakerTarget): Entry | 'ambiguous' | 'unknown-project' | 'denied' {
  if (!scope.length) return 'denied'
  const wanted = ask.instance ?? ask.bound ?? (weaker === 'the folder names the target' ? ask.folder : undefined)
  if (ask.instance && ask.bound && ask.instance !== ask.bound) return 'ambiguous'
  if (ask.change && ((!wanted && weaker !== 'one match is enough for a change') || (!ask.project && weaker !== 'ignore the project name' &&
    weaker !== 'the folder names the target'))) return 'ambiguous'
  const found = registry.filter(entry => (entry.host === ask.host || weaker === 'ignore the host') && (scope.includes(entry.project) || weaker === 'list hidden projects') &&
    (!wanted || entry.instance === wanted) && (!ask.project || entry.project === ask.project || weaker === 'ignore the project name'))
  if (!found.length) return 'unknown-project'
  return found.length === 1 || weaker === 'the first match wins' ? found[0] : 'ambiguous'
}

export const registry: Entry[] = [{ host: 'h', instance: 'X', project: 'P' }, { host: 'h', instance: 'Y', project: 'P' }]

/** Every request against every small registry. */
export function targets(weaker?: WeakerTarget) {
  const all: Entry[] = [...registry, { host: 'h', instance: 'Z', project: 'Q' }], found = new Set<string>(), results: Record<string, number> = {}
  let count = 0
  for (const set of [0, 1, 2, 3, 4, 5, 6, 7]) for (const host of ['h', 'other']) for (const change of [true, false]) for (const instance of [undefined, 'X', 'Y', 'Z',
    'W']) for (const project of [undefined, 'P', 'Q'])
    for (const bound of [undefined, 'X']) for (const folder of [undefined, 'X']) for (const scope of [[], ['P'], ['Q'], ['P', 'Q']]) {
      count++
      const entries = all.filter((_, i) => set & (1 << i)), ask = { host, change, instance, project, bound, folder }, result = target(entries, ask, scope, weaker)
      const name = typeof result === 'string' ? result : 'found'
      results[name] = (results[name] ?? 0) + 1
      if (typeof result === 'string') continue
      // The words of the request must describe this instance and no other one that the caller may see.
      const fits = (entry: Entry) => entry.host === host && scope.includes(entry.project) && [undefined, entry.instance].includes(instance) && [undefined, entry.instance].includes(bound) &&
        [undefined, entry.project].includes(project)
      if (!scope.includes(result.project)) found.add('hidden project shown')
      else if (!fits(result)) found.add('another target')
      else if (entries.filter(fits).length > 1) found.add('guessed')
      if (change && result.instance !== instance && result.instance !== bound) found.add('changed without a named instance')
    }
  return { count, results, found: [...found] }
}
