type Mail = 'none' | 'saved' | 'calling' | 'confirmed'
export type Notices = {
  outage: 'none' | 'open' | 'closed', mail: Record<'opening' | 'recovery', Mail>, mayPage: boolean
  // What a sender remembers without saving it, calls on their way, and what the paging service really accepted.
  memory: boolean, calls: readonly ('opening' | 'recovery')[], accepted: Record<'opening' | 'recovery', number>
}
export type Act = { do: 'fail' } | { do: 'recover' } | { do: 'crash' } | { do: 'end right' } | { do: 'flush' } | { do: 'send' | 'arrive' | 'lose' | 'reply', what: 'opening' | 'recovery' } |
  { do: 'look up', what: 'opening' | 'recovery', reachable: boolean }
export type WeakerNotice = 'save the notice later' | 'send again after a crash' | 'not found means not sent' | 'sent means confirmed' | 'an unreachable service confirms' | 'send without the right'
export const quiet: Notices = { outage: 'none', mail: { opening: 'none', recovery: 'none' }, mayPage: true, memory: false, calls: [], accepted: { opening: 0, recovery: 0 } }

/** One step of the two notices of an outage. Undefined means that this cannot happen now. */
export function notify(s: Notices, a: Act, weaker?: WeakerNotice): { state: Notices, answer: string } | undefined {
  const to = (answer: string, change: Partial<Notices> = {}) => ({ answer, state: { ...s, ...change } })
  const mark = (what: 'opening' | 'recovery', mail: Mail) => ({ mail: { ...s.mail, [what]: mail } }), later = weaker === 'save the notice later'
  switch (a.do) {
    case 'fail': return s.outage === 'none' ? to('opened', { outage: 'open', ...(later ? { memory: true } : mark('opening', 'saved')) }) : undefined
    case 'recover': return s.outage === 'open' ? to('closed', { outage: 'closed', ...mark('recovery', 'saved') }) : undefined
    case 'flush': return s.memory ? to('saved', { memory: false, ...mark('opening', 'saved') }) : undefined
    case 'crash': return to('restarted', { memory: false, ...(weaker === 'send again after a crash' && s.mail.opening === 'calling' && mark('opening', 'saved')) })
    case 'end right': return s.mayPage ? to('done', { mayPage: false }) : undefined
    case 'send':
      if (s.mail[a.what] === 'none') return
      if (!s.mayPage && weaker !== 'send without the right') return to('not allowed')
      // Saved as calling before the call leaves. A second sender finds that mark.
      if (s.mail[a.what] !== 'saved') return to('already sent')
      return to('calling', { ...mark(a.what, weaker === 'sent means confirmed' ? 'confirmed' : 'calling'), calls: [...s.calls, a.what].sort() })
    case 'arrive': return s.calls.includes(a.what) ? to('accepted', { calls: s.calls.filter((_, i) => i !== s.calls.indexOf(a.what)), accepted: { ...s.accepted,
      [a.what]: s.accepted[a.what] + 1 } }) : undefined
    case 'lose': return s.calls.includes(a.what) ? to('silence', { calls: s.calls.filter((_, i) => i !== s.calls.indexOf(a.what)) }) : undefined
    case 'reply': return s.accepted[a.what] && s.mail[a.what] === 'calling' ? to('confirmed', mark(a.what, 'confirmed')) : undefined
    case 'look up':
      if (s.mail[a.what] !== 'calling') return
      if (!a.reachable) return weaker === 'an unreachable service confirms' ? to('confirmed', mark(a.what, 'confirmed')) : to('uncertain')
      if (s.accepted[a.what]) return to('confirmed', mark(a.what, 'confirmed'))
      return to('uncertain', weaker === 'not found means not sent' ? mark(a.what, 'saved') : {})
  }
}

const kinds = ['opening', 'recovery'] as const

// Written from the promises, on what the paging service really has. It never calls notify.
function brokenNotice(before: Notices, a: Act, after: Notices) {
  if (a.do === 'crash' && after.outage !== 'none' && after.mail.opening === 'none') return 'nobody is told'
  if (after.outage === 'closed' && after.mail.recovery === 'none') return 'nobody is told'
  for (const what of kinds) {
    if (after.accepted[what] + after.calls.filter(call => call === what).length > 1) return 'paged twice'
    if (after.mail[what] === 'confirmed' && !after.accepted[what]) return 'false confirmation'
  }
  if (after.calls.length > before.calls.length && !before.mayPage) return 'paged without the right'
}

const acts: Act[] = [{ do: 'fail' }, { do: 'recover' }, { do: 'crash' }, { do: 'end right' }, { do: 'flush' }, ...kinds.flatMap((what): Act[] =>
  [...(['send', 'arrive', 'lose', 'reply'] as const).map(name => ({ do: name, what })), { do: 'look up', what, reachable: true }, { do: 'look up', what, reachable: false }])]

/** Every order of the steps, with every broken promise. */
export function exploreNotices(weaker?: WeakerNotice) {
  const seen = new Set([JSON.stringify(quiet)]), queue = [quiet], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const act of acts) {
    const next = notify(before, act, weaker)
    if (!next) continue
    steps++
    answers.add(act.do + ' ' + next.answer)
    const fault = brokenNotice(before, act, next.state), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    else if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found: [...found] }
}
