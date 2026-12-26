// The shared request allowance of BO-02: admission before a call, settlement after its reply.
export type Pool = 'core' | 'points'
type Call = {
  at: 'travelling' | 'handled' | 'settled', cost: number, header: number
  // No reply for 60 seconds.
  overdue: boolean
  // Taken out of a known allowance at the start.
  reserved: boolean
  // Calls that ended without a header while this one was open and the allowance was unknown. Its header may not show their cost.
  unseen: number
}
export type Allowance = { github: Record<Pool, number>, left: Record<Pool, number | null>, calls: Partial<Record<Op, Call>> }
// Actor a has two calls and may make one. Actor b also has a background sweep and a GraphQL call.
const ops = { a1: ['a', 'core', false], a2: ['a', 'core', false], b1: ['b', 'core', false], sweep: ['b', 'core', true], b2: ['b', 'points', false] } as const
export type Op = keyof typeof ops
export type Spend = { do: 'admit', op: Op, store: boolean } | { do: 'handle', op: Op, cost: 0 | 1 } | { do: 'settle', op: Op, header: boolean } | { do: 'restart' } | { do: 'minute passes' }
export type WeakerSpend = 'a header refunds' | 'a failed store grants' | 'restart restores the allowance' | 'unknown means free' | 'one pool' | 'the sweep takes the last request' |
  'an overdue call is written off' | 'a probe returns what it never reserved' | 'a second reply returns it again' |
  'an old header is complete'
const actorLimit = { a: 1, b: 2 }, keepForPeople = 1, probeMs = 60_000
/** Whether a new probe may go: the last one was sent at least a minute ago. */
export const probeDue = (nowMs: number, sentMs: number, waitMs = probeMs) => nowMs >= sentMs + waitMs

/** One decision of the shared store about one call. Undefined means that this cannot happen now. */
export function spend(s: Allowance, a: Spend, weaker?: WeakerSpend): { state: Allowance, answer: string } | undefined {
  const names = Object.keys(ops) as Op[]
  if (a.do === 'restart') return { state: weaker === 'restart restores the allowance' ? { ...s, left: { ...s.left, core: 2 } } : s, answer: 'done' }
  // Every open call is now older than probeDue asks for.
  if (a.do === 'minute passes') return { answer: 'done', state: { ...s, calls: Object.fromEntries(names.flatMap(name => s.calls[name] ? [[name, { ...s.calls[name], overdue: s.calls[name].at !== 'settled' }]] : [])) } }
  const [actor, pool, background] = ops[a.op], call = s.calls[a.op], left = s.left[pool]
  const to = (answer: string, next?: Call, remaining = left) =>
    ({ answer, state: next ? { ...s, calls: { ...s.calls, [a.op]: next }, left: { ...s.left, [pool]: remaining } } : s })
  const open = names.filter(name => ops[name][1] === pool && s.calls[name] && s.calls[name].at !== 'settled')
  switch (a.do) {
    case 'admit': {
      if (!a.store && weaker !== 'a failed store grants') return to('unavailable')
      if (call) return to('duplicate')
      const sent: Call = { at: 'travelling', cost: 1, header: 0, overdue: false, reserved: left !== null, unseen: 0 }
      if (!a.store) return to('admitted', sent)
      if (names.filter(name => s.calls[name] && ops[name][0] === actor && ops[name][1] === pool).length >= actorLimit[actor]) return to('actor limit')
      if (left === null) return open.some(name => !s.calls[name]!.overdue) && weaker !== 'unknown means free' ? to('unknown') : to('admitted', sent)
      if (left < 1) return to('empty')
      if (background && left - 1 < keepForPeople && weaker !== 'the sweep takes the last request') return to('kept for people')
      const next = to('admitted', sent, left - 1)
      if (weaker === 'one pool') next.state.left = { core: left - 1, points: left - 1 }
      return next
    }
    case 'handle': {
      if (call?.at !== 'travelling') return
      const limited = s.github[pool] === 0, cost = limited ? 0 : a.cost, header = s.github[pool] - cost
      const next = to(limited ? 'limited' : 'done', { ...call, at: 'handled', cost, header })
      return { ...next, state: { ...next.state, github: { ...s.github, [pool]: header } } }
    }
    case 'settle': {
      if (call?.at === 'settled' && weaker !== 'a second reply returns it again') return to('duplicate reply')
      if (!call || call.at === 'travelling') return
      // Only this call's own unused part comes back. Others may still be on their way, also the overdue ones.
      const back = call.reserved || weaker === 'a probe returns what it never reserved' ? 1 - call.cost : 0
      const others = open.filter(name => name !== a.op && !(weaker === 'an overdue call is written off' && s.calls[name]!.overdue)).length
      const own = left === null ? null : left + back, seen = Math.max(0, call.header - others - (left !== null || weaker === 'an old header is complete' ? 0 : call.unseen))
      const known = !a.header ? own : weaker === 'a header refunds' ? call.header : own === null ? seen : Math.min(own, seen)
      const next = to('settled', { ...call, at: 'settled', overdue: false, unseen: 0 }, known)
      if (!a.header && left === null) for (const name of open) if (name !== a.op) next.state.calls[name] = { ...s.calls[name]!, unseen: s.calls[name]!.unseen + 1 }
      return next
    }
  }
}

// Written from the promises, on what GitHub really has. It never calls spend.
function brokenSpend(before: Allowance, a: Spend, after: Allowance, answer: string) {
  if (a.do === 'restart') return JSON.stringify(after) === JSON.stringify(before) ? undefined : 'forgotten'
  if (a.do === 'minute passes') return JSON.stringify([after.github, after.left]) === JSON.stringify([before.github, before.left]) ? undefined : 'forgotten'
  const [, pool, background] = ops[a.op], other = pool === 'core' ? 'points' : 'core'
  if (after.left[other] !== before.left[other]) return 'mixed units'
  if (answer === 'limited' && before.calls[a.op]!.reserved) return 'sent without allowance'
  // What the store offers and what is still on its way must fit into what GitHub has.
  const coming = (Object.keys(ops) as Op[]).filter(name => ops[name][1] === pool && after.calls[name]?.at === 'travelling').length
  if (after.left[pool] && after.left[pool] + coming > after.github[pool]) return 'offered twice'
  if (a.do !== 'admit' || answer !== 'admitted') return
  if (!a.store) return 'granted without the store'
  const waiting = (Object.keys(ops) as Op[]).filter(name => ops[name][1] === pool && before.calls[name] && before.calls[name].at !== 'settled' && !before.calls[name].overdue).length
  if (before.left[pool] === null && waiting) return 'second probe too early'
  if (background && before.left[pool] === 1) return 'last request to a sweep'
}

// 'one window' has all five calls and no waiting. 'slow replies' has the four core calls, an unknown start and waiting.
export function exploreSpend(domain: 'one window' | 'slow replies', weaker?: WeakerSpend, stopAt?: string) {
  const slow = domain === 'slow replies', used = (Object.keys(ops) as Op[]).filter(op => !slow || op !== 'b2')
  const queue: Allowance[] = [0, 1, 2, 3].flatMap(core => (slow ? [null] : [core, null]).map(left => ({ github: { core, points: 1 }, left: { core: left, points: 1 }, calls: {} })))
  const spends: Spend[] = [{ do: 'restart' }, ...(slow ? [{ do: 'minute passes' } as const] : []), ...used.flatMap((op): Spend[] => [{ do: 'admit', op, store: true }, { do: 'admit', op, store: false },
    { do: 'handle', op, cost: 0 }, { do: 'handle', op, cost: 1 }, { do: 'settle', op, header: true }, { do: 'settle', op, header: false }])]
  const key = ({ github, left, calls }: Allowance) => JSON.stringify([github, left, Object.keys(ops).map(op => calls[op as Op] ?? 0)])
  const seen = new Set(queue.map(key)), answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  search: for (const before of queue) for (const action of spends) {
    const next = spend(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(next.answer)
    const fault = brokenSpend(before, action, next.state, next.answer), name = key(next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) break search
    else if (!seen.has(name)) { seen.add(name); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found }
}
