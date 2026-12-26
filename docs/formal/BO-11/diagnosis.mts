/** Split a red group in order, two probes at a time. A probe only explains. It gives no permission to land. */
export function diagnose(group: string, probe: (part: string) => 'red' | 'green' | 'lost', budget: number, blameHalves = false) {
  const alone: string[] = [], unresolved: string[] = []
  let used = 0
  const split = (part: string) => {
    if (part.length === 1) { alone.push(part); return }
    if (used + 2 > budget) { unresolved.push(part); return }
    used += 2
    const middle = part.length >> 1, halves = [part.slice(0, middle), part.slice(middle)], results = halves.map(probe)
    if (blameHalves && results.every(result => result === 'green')) alone.push(...part)
    // Two green halves can still fail together, and a lost reply says nothing.
    else if (!results.includes('red') || results.includes('lost')) unresolved.push(part)
    halves.forEach((half, i) => { if (results[i] === 'red') split(half) })
  }
  split(group)
  return { alone, unresolved, used }
}
