export type Seen = { on: 'this input' | 'another head' | 'target', base: 'used' | 'old' | null, failure: 'same' | 'other' | null, result: 'failed' | 'passed' }
export type WeakerBlame = 'another head is the same input' | 'an old base is enough' | 'any other test is enough' | 'an unknown base is the used one' | 'an unknown test is the same' |
  'one failure is a flake' | 'one failed run on the target is enough'

/** The mark that other observations prove for one failure of a run. A mark needs the same test and the base that this run used. */
export function blame(observations: readonly Seen[], weaker?: WeakerBlame): 'flake' | 'target fault' | 'unknown' {
  const proof = observations.filter(({ base, failure }) =>
    (base === 'used' || (base === 'old' && weaker === 'an old base is enough') || (base === null && weaker === 'an unknown base is the used one')) &&
    (failure === 'same' || (failure === 'other' && weaker === 'any other test is enough') || (failure === null && weaker === 'an unknown test is the same')))
  // The same input failed and passed.
  if (proof.some(seen => seen.result === 'passed' && (seen.on === 'this input' || (seen.on === 'another head' && weaker === 'another head is the same input')))) return 'flake'
  const target = proof.filter(seen => seen.on === 'target'), failed = target.some(seen => seen.result === 'failed')
  // The target is one input too. Both results there are a flake, not a fault of the target.
  if (failed && target.some(seen => seen.result === 'passed') && weaker !== 'one failed run on the target is enough') return 'flake'
  if (failed) return 'target fault'
  return weaker === 'one failure is a flake' ? 'flake' : 'unknown'
}

type Real = 'new fault' | 'flaky test' | 'broken target'
// What each real fault lets a reader see. A missing name can hide any value.
function possible(real: Real, seen: Seen): boolean {
  if (seen.base === null) return (['used', 'old'] as const).some(base => possible(real, { ...seen, base }))
  if (seen.failure === null) return (['same', 'other'] as const).some(failure => possible(real, { ...seen, failure }))
  if (seen.base === 'old' || seen.failure === 'other' || seen.on === 'another head' || real === 'flaky test') return true
  return seen.result === (seen.on === 'target' && real === 'new fault' ? 'passed' : 'failed')
}

/** Every list of up to two observations that each real fault can give. It judges by the real fault and never reads the rule. */
export function blames(weaker?: WeakerBlame) {
  const rows: Seen[] = (['this input', 'another head', 'target'] as const).flatMap(on => (['used', 'old', null] as const).flatMap(base =>
    (['same', 'other', null] as const).flatMap(failure => (['failed', 'passed'] as const).map(result => ({ on, base, failure, result })))))
  const lists = [[], ...rows.map(a => [a]), ...rows.flatMap(a => rows.map(b => [a, b]))], results: Record<string, number> = {}, found = new Set<string>()
  for (const real of ['new fault', 'flaky test', 'broken target'] as const) for (const list of lists.filter(rows => rows.every(row => possible(real, row)))) {
    const mark = blame(list, weaker), is = (on: Seen['on'], result: Seen['result']) => list.some(seen => JSON.stringify(seen) === JSON.stringify({ on, base: 'used', failure: 'same', result }))
    results[mark] = (results[mark] ?? 0) + 1
    if (mark !== 'unknown' && real === 'new fault') found.add('new fault excused')
    if (mark === 'flake' && real === 'broken target') found.add('broken target called a flake')
    if (mark === 'target fault' && is('target', 'failed') && is('target', 'passed')) found.add('flake called a target fault')
    if (mark === 'unknown' && (is('this input', 'passed') || is('target', 'failed'))) found.add('proof not used')
  }
  return { results, found: [...found].sort() }
}
