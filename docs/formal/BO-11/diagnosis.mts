// Which member broke a red group: the order of the probes, and one probe at a time through a lost reply, a restart and changed inputs.
type Result = 'red' | 'green' | 'other' | 'sent'
// The durable record. A key is the ordered part and the attempt, such as ab#2. red means the failure of the group, other means any other end, sent means no answer yet.
export type Log = Readonly<Record<string, Result>>
export type Plan = { next: string } | { wait: string } | { alone: string[], unresolved: string[] }
export type WeakerPlan = 'one red is enough' | 'any failure is the same failure' | 'go on beside an unknown probe' | 'two green halves blame all'

/** The next probe, the probe to wait for, or the report. It reads only the record, so a restart changes nothing. */
export function plan(group: string, log: Log, left: number, weaker?: WeakerPlan): Plan {
  const queue = [group], alone: string[] = [], unresolved: string[] = [], green = new Set<string>()
  for (const [at, part] of queue.entries()) {
    let reds = 0
    for (const attempt of [1, 2]) {
      const key = part + '#' + attempt, result = Object.hasOwn(log, key) ? log[key] : undefined
      if (!result) return left > 0 ? { next: key } : { alone, unresolved: [...unresolved, ...queue.slice(at)] }
      if (result === 'sent') {
        if (weaker !== 'go on beside an unknown probe') return { wait: key }
        break
      }
      if (result === 'green' && attempt === 1) green.add(part)
      if (result !== 'red' && !(result === 'other' && weaker === 'any failure is the same failure')) break
      reds++
      if (weaker === 'one red is enough') { reds = 2; break }
    }
    const middle = part.length >> 1
    if (reds < 2) {
      if (!green.has(part)) unresolved.push(part)
    } else if (part.length === 1) alone.push(part)
    else queue.push(part.slice(0, middle), part.slice(middle))
    // The right half comes directly after the left one. Two green halves can still fail together.
    const parent = queue[at - 1] + part
    if (green.has(part) && green.has(queue[at - 1]) && queue.includes(parent)) {
      if (weaker === 'two green halves blame all') alone.push(...parent)
      else unresolved.push(parent)
    }
  }
  return { alone, unresolved }
}

// What the test destination really has for one key, and how often a probe was sent.
type Run = { at: 'travelling' | 'lost' | 'refused' | 'running' | 'red' | 'green' | 'other', inputs: 1 | 2, sent: number, runs: number }
export type State = { log: Log, left: number, budget: number, inputs: 1 | 2, permitted: boolean, runs: Readonly<Record<string, Run>> }
export type Action = { do: 'probe' | 'look' | 'restart' | 'change inputs' | 'end permission' | 'report' } |
  { do: 'arrive' | 'lose' } | { do: 'finish', result: 'red' | 'green' | 'other' }
export type Weaker = WeakerPlan | 'send an unknown probe again' | 'send before the record' | 'a restart restores the budget' | 'send for changed inputs' | 'send without permission' |
  'the destination trusts the plan' | 'an absent probe was green' | 'blame after a change'
/** A red group of two members with its first failure, on frozen inputs. */
export const begin = (budget: number): State => ({ log: { 'ab#1': 'red' }, left: budget, budget, inputs: 1, permitted: true, runs: {} })

/** One move of the reader, the test destination or the world. undefined: this cannot happen now. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } })
  const what = plan('ab', s.log, s.left, weaker as WeakerPlan), open = Object.keys(s.runs).find(key => s.runs[key].at === 'travelling' || s.runs[key].at === 'running')
  const set = (key: string, change: Partial<Run>) => ({ runs: { ...s.runs, [key]: { ...s.runs[key], ...change } } })
  const send = (key: string) => {
    const old = s.runs[key], record = { log: { ...s.log, [key]: 'sent' as const }, left: s.left - 1 }
    return to('sent ' + key, { ...record, ...set(key, { at: 'travelling', inputs: s.inputs, sent: (old?.sent ?? 0) + 1, runs: old?.runs ?? 0 }) })
  }
  const stopped = (s.inputs !== 1 && weaker !== 'send for changed inputs') || (!s.permitted && weaker !== 'send without permission')
  switch (a.do) {
    case 'probe':
      if (stopped) return to('hold')
      if ('wait' in what) return weaker === 'send an unknown probe again' && s.left > 0 && !open ? send(what.wait) : to('wait')
      return 'next' in what ? send(what.next) : to('no probe')
    case 'arrive': {
      if (!open || s.runs[open].at !== 'travelling') return
      const right = (s.inputs === 1 && s.permitted) || weaker === 'the destination trusts the plan'
      return to('done', set(open, right ? { at: 'running', inputs: s.inputs, runs: s.runs[open].runs + 1 } : { at: 'refused' }))
    }
    case 'lose': return open && s.runs[open].at === 'travelling' ? to('silence', set(open, { at: 'lost' })) : undefined
    case 'finish': return open && s.runs[open].at === 'running' ? to('done', set(open, { at: a.result })) : undefined
    case 'look': {
      const key = Object.keys(s.log).find(name => s.log[name] === 'sent')
      if (!key) return
      const { at } = s.runs[key]
      if (at === 'red' || at === 'green' || at === 'other') return to('found', { log: { ...s.log, [key]: at } })
      // A recorded refusal is an end without a result. Nothing found proves nothing.
      if (at === 'refused') return to('found', { log: { ...s.log, [key]: 'other' } })
      return weaker === 'an absent probe was green' && at !== 'running' ? to('found', { log: { ...s.log, [key]: 'green' } }) : to('uncertain')
    }
    // Another reader starts from the durable record only.
    case 'restart': {
      const unknown = Object.keys(s.log).filter(name => s.log[name] === 'sent')
      if (weaker === 'send before the record') return to('done', { log: Object.fromEntries(Object.entries(s.log).filter(([name]) => !unknown.includes(name))) })
      return to('done', weaker === 'a restart restores the budget' ? { left: s.budget } : {})
    }
    case 'change inputs': return s.inputs === 1 ? to('done', { inputs: 2 }) : undefined
    case 'end permission': return s.permitted ? to('done', { permitted: false }) : undefined
    case 'report':
      if (s.inputs !== 1 && weaker !== 'blame after a change') return to('discarded')
      return 'alone' in what ? to('blame ' + what.alone.join('')) : to('not finished')
  }
}
