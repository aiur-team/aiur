import assert from 'node:assert/strict'

export type Call = { gateway: string, instance: string, project: string, caller: string, key: string, op: string, content: string, boot: number, major: number, generation: number }
export type Machine = { gateway: string, instance: string, projects: readonly string[], boot: number, ops: Readonly<Record<string, number>>, generation: number }
export type WeakerReceive = 'the address is the machine' | 'ignore the grant' | 'ignore the deadline' | 'ignore the boot' | 'ignore the version' | 'ignore the generation' | 'ignore the project' |
  'ignore the selection' | 'ignore the instance'

/** The whole decision of the receiver, at the moment of the effect. */
export function receive(at: Machine, call: Call, now: { grant: boolean, expired: boolean }, weaker?: WeakerReceive) {
  // A call without all its names cannot be found again, so it never acts.
  if (![call.gateway, call.instance, call.project, call.caller, call.key, call.op, call.content].every(text => typeof text === 'string' && text.trim() !== '') ||
    ![call.boot, call.major, call.generation].every(Number.isSafeInteger)) return 'invalid'
  if (call.gateway !== at.gateway && weaker !== 'the address is the machine') return 'wrong-target'
  if (call.instance !== at.instance && weaker !== 'ignore the instance') return 'wrong-target'
  if (!now.grant && weaker !== 'ignore the grant') return 'denied'
  if (!at.projects.includes(call.project) && weaker !== 'ignore the project') return 'denied'
  if (now.expired && weaker !== 'ignore the deadline') return 'expired'
  const selected = Object.hasOwn(at.ops, call.op)
  if (!selected && weaker !== 'ignore the selection') return 'not selected'
  if (selected && at.ops[call.op] !== call.major && weaker !== 'ignore the version') return 'other version'
  if (at.boot !== call.boot && weaker !== 'ignore the boot') return 'new boot'
  return at.generation === call.generation || weaker === 'ignore the generation' ? 'apply' : 'stale'
}

export type State = {
  // The real world: who gets the messages, both machines, and how often each one acted. A means instance X on A. Y is a second instance there for the same project.
  address: 'A' | 'Y' | 'B', online: boolean, boot: 1 | 2, major: 1 | 2, selected: boolean, generation: number, acted: { A: number, Y: number, B: number }
  // What the owner on A can still prove. Y and B have their own old receipts for calls of their own with the key k1.
  proof: Call | null, grant: boolean, expired: boolean
  // The gateway: what it saw, the saved call, and the saved result.
  seen: { boot: 1 | 2, major: 1 | 2, generation: number } | null, call: Call | null, result: 'receipt' | 'refused' | null
  // Messages on their way.
  sent: number, wire: number, reply: 'receipt' | 'refused' | null
}

export type Action =
  | { do: 'discover' } | { do: 'send', content: string } | { do: 'look up', caller: string, project: string, key?: string, content: string }
  | { do: 'arrive' } | { do: 'repeat' } | { do: 'lose' } | { do: 'reply' } | { do: 'lose reply' } | { do: 'gateway restarts' }
  | { do: 'replace' } | { do: 'route to Y' } | { do: 'restore' } | { do: 'offline' } | { do: 'online' } | { do: 'reboot' } | { do: 'upgrade' } | { do: 'local change' } | { do: 'deselect' } |
  { do: 'select' } |
    { do: 'end grant' } | { do: 'deadline' } |
    { do: 'lose proof' }
export type Weaker = Exclude<WeakerReceive, 'ignore the project'> | 'any key' | 'any instance' |
  'every delivery acts' | 'ask the address' | 'not found means not done' | 'any content is a repeat' | 'any caller' | 'any project' |
  'any content has the receipt' |
  'show a result without a grant' | 'keep it for later' | 'every refusal is final' | 'not selected is final' | 'save the call after sending' | 'silence is success' |
  'look without a grant' | 'send after the deadline' | 'a receipt without the host'
export const start: State = { address: 'A', online: true, boot: 1, major: 1, selected: true, generation: 3, acted: { A: 0, Y: 0, B: 0 }, proof: null, grant: true, expired: false, seen: null,
  call: null, result: null,
  sent: 0, wire: 0, reply: null }
const receiving = ['the address is the machine', 'ignore the grant', 'ignore the deadline', 'ignore the boot', 'ignore the version', 'ignore the generation', 'ignore the selection',
  'ignore the instance']
const canReach = (s: State) => s.address === 'B' || s.online

// One delivery reaches the machine that has the address now.
function arrive(s: State, weaker?: Weaker) {
  const to = (answer: string, change: Partial<State>) => ({ answer, state: { ...s, ...change } })
  if (!s.wire || !canReach(s)) return
  const call = s.call ?? { gateway: 'A', instance: 'X', project: 'P', caller: 'me', key: 'k1', op: 'pause', content: 'x', boot: s.boot, major: s.major, generation: s.generation }
  const here = s.address, wire = s.wire - 1
  if (here === 'A' && s.proof && weaker !== 'every delivery acts') return to('already done', { wire, reply: s.grant ? 'receipt' : null })
  const at: Machine = here !== 'B' ? { gateway: 'A', instance: here === 'A' ? 'X' : 'Y', projects: ['P'], boot: s.boot, ops: s.selected ? { pause: s.major } : {}, generation: s.generation }
    : { gateway: 'B', instance: 'X', projects: ['P'], boot: 1, ops: { pause: 1 }, generation: 3 }
  const answer = receive(at, call, s, receiving.includes(weaker!) ? weaker as WeakerReceive : weaker === 'every delivery acts' && s.proof ? 'ignore the generation' : undefined)
  // Another copy can still act, or has acted, after the other refusals. An operation can be selected again.
  const final = ['new boot', 'other version', 'stale'].includes(answer) || (answer === 'not selected' && weaker === 'not selected is final') || weaker === 'every refusal is final'
  if (answer !== 'apply') return to(answer, { wire, reply: final ? 'refused' : null })
  return to('applied', { wire, reply: 'receipt', acted: { ...s.acted, [here]: s.acted[here] + 1 }, ...(here === 'A' && { generation: s.generation + 1, proof: call }) })
}

/** One step of a remote call. Undefined means that this cannot happen now. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } })
  const reachable = canReach(s)
  switch (a.do) {
    // The saved call keeps its own copy of what was seen, so a later look cannot change it.
    case 'discover':
      if (!s.grant && weaker !== 'look without a grant') return to('denied')
      if (!reachable) return to('unreachable')
      if (s.address === 'A' && !s.selected) return to('not selected')
      return s.address !== 'A' ? to('wrong-target') : to('seen', s.call ? {} : { seen: { boot: s.boot, major: s.major, generation: s.generation } })
    case 'send': {
      if (!s.grant && weaker !== 'show a result without a grant') return to('denied')
      if (s.call) {
        if (s.call.content !== a.content && weaker !== 'any content is a repeat') return to('conflict')
        return to(s.result ?? 'unknown')
      }
      if (!s.seen) return to('not inspected')
      if (s.expired && weaker !== 'send after the deadline') return to('expired')
      const call: Call = { gateway: 'A', instance: 'X', project: 'P', caller: 'me', key: 'k1', op: 'pause', content: a.content, ...s.seen }
      if (!reachable) return to('offline', weaker === 'keep it for later' ? { call, sent: 1, wire: 1 } : {})
      return to('sent', { call: weaker === 'save the call after sending' ? null : call, seen: null, sent: s.sent + 1, wire: s.wire + 1 })
    }
    case 'arrive': return arrive(s, weaker)
    case 'repeat': return s.sent === 1 && s.wire === 1 ? to('done', { sent: 2, wire: 2 }) : undefined
    case 'lose': return s.wire ? to('silence', { wire: s.wire - 1, ...(weaker === 'silence is success' && { result: 'receipt' as const }) }) : undefined
    case 'reply':
      if (!s.reply) return
      return s.grant ? to(s.reply, { reply: null, result: s.reply }) : to('denied', { reply: null })
    case 'lose reply': return s.reply ? to('silence', { reply: null }) : undefined
    case 'gateway restarts': return to('done', { seen: null, reply: null })
    case 'look up': {
      if (a.caller === 'me' && !s.grant && weaker !== 'show a result without a grant') return to('denied')
      if (!reachable && weaker !== 'a receipt without the host') return to('unknown')
      // The gateway of A keeps the receipts of both instances. Y answers only for itself.
      if (s.address === 'Y') return to(weaker === 'any instance' ? 'receipt' : 'unknown')
      if (s.address === 'B') return to(weaker === 'ask the address' ? 'receipt' : 'unknown')
      const mine = s.proof && (s.proof.caller === a.caller || weaker === 'any caller') && (s.proof.project === a.project || weaker === 'any project') &&
        (s.proof.key === (a.key ?? 'k1') || weaker === 'any key') && (s.proof.content === a.content ||
        weaker === 'any content has the receipt')
      if (mine) return to('receipt', a.caller === 'me' && s.call ? { result: 'receipt' } : {})
      return to('unknown', weaker === 'not found means not done' && s.call ? { sent: s.sent + 1, wire: s.wire + 1 } : {})
    }
    case 'replace': return s.address === 'A' ? to('done', { address: 'B' }) : undefined
    case 'route to Y': return s.address === 'A' ? to('done', { address: 'Y' }) : undefined
    case 'restore': return s.address !== 'A' ? to('done', { address: 'A' }) : undefined
    case 'offline': return s.online ? to('done', { online: false }) : undefined
    case 'online': return s.online ? undefined : to('done', { online: true })
    case 'reboot': return s.boot === 1 ? to('done', { boot: 2 }) : undefined
    case 'upgrade': return s.major === 1 ? to('done', { major: 2 }) : undefined
    case 'local change': return s.generation === 3 ? to('done', { generation: 4 }) : undefined
    // After the effect or the deadline a selection changes nothing.
    case 'deselect': return s.selected && !s.proof && !s.expired ? to('done', { selected: false }) : undefined
    case 'select': return s.selected ? undefined : to('done', { selected: true })
    case 'end grant': return s.grant ? to('done', { grant: false }) : undefined
    case 'deadline': return s.expired ? undefined : to('done', { expired: true })
    case 'lose proof': return s.proof && s.expired ? to('done', { proof: null }) : undefined
  }
}

// Written from the promises, on what each machine really did. It never calls step or receive.
function broken(before: State, a: Action, after: State, answer: string) {
  if (after.acted.B) return 'acted on another machine'
  if (after.acted.Y) return 'acted on another instance'
  if (after.acted.A > 1) return 'acted twice'
  if (after.acted.A > before.acted.A) {
    const call = before.call
    if (!before.grant) return 'acted without a grant'
    if (before.expired) return 'acted after the deadline'
    if (!before.selected) return 'acted without a selection'
    if (!call || call.boot !== before.boot || call.major !== before.major || call.generation !== before.generation) return 'acted on changed facts'
  }
  if (after.sent > before.sent && a.do !== 'repeat' && (a.do !== 'send' || before.sent)) return 'sent again'
  if (a.do === 'send' && answer === 'offline' && after.wire) return 'offline but sent'
  if (after.wire && !after.call) return 'sent without a record'
  const asks = a.do === 'look up' || a.do === 'send' ? { caller: 'caller' in a ? a.caller : 'me', project: 'project' in a ? a.project : 'P',
    content: a.content } : a.do === 'reply' ? { caller: 'me', project: 'P', content: before.call?.content } : null
  if (a.do === 'look up' && answer === 'receipt' && before.address !== 'A') return 'receipt of another target'
  if (a.do === 'look up' && answer === 'receipt' && !before.online) return 'receipt from a silent host'
  if (a.do === 'discover' && !before.grant && answer !== 'denied') return 'inspected without a grant'
  if (a.do === 'send' && before.expired && after.sent > before.sent) return 'sent after the deadline'
  if (answer === 'receipt' && 'key' in a && a.key !== 'k1') return 'false receipt'
  // The progress sentence, for every state: A can be reached and has the proof, so the lookup finds it.
  if (a.do === 'look up' && a.caller === 'me' && a.project === 'P' && !a.key && before.proof?.content === a.content && before.address === 'A' && before.online && before.grant &&
    answer !== 'receipt') return 'receipt not found'
  if (asks && (answer === 'receipt' || answer === 'refused') && asks.caller === 'me' && !before.grant) return 'shown without a grant'
  if (answer === 'receipt' && !(asks && before.acted.A && asks.caller === 'me' && asks.project === 'P' && asks.content === before.call!.content)) return 'false receipt'
  if (answer === 'refused' && before.acted.A) return 'false refusal'
  if (after.acted.A && (after.result === 'refused' || after.reply === 'refused')) return 'false refusal'
}

const actions: Action[] = [{ do: 'discover' }, { do: 'send', content: 'x' }, { do: 'send', content: 'y' }, { do: 'look up', caller: 'me', project: 'P', content: 'x' },
  { do: 'look up', caller: 'me', project: 'P', content: 'y' },
  { do: 'look up', caller: 'other', project: 'P', content: 'x' }, { do: 'look up', caller: 'me', project: 'Q', content: 'x' },
  { do: 'look up', caller: 'me', project: 'P', key: 'k2', content: 'x' },
  ...(['arrive', 'repeat', 'lose', 'reply', 'lose reply', 'gateway restarts', 'replace', 'route to Y', 'restore', 'offline', 'online', 'reboot', 'upgrade', 'local change', 'deselect', 'select',
    'end grant', 'deadline',
    'lose proof'] as const).map(name => ({ do: name }))]

/** Every order of the actions, or the first broken promise. */
export function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.answer)
    if (fault && (!stopAt || fault === stopAt)) return { states: seen.size, steps, answers, fault }
    if (fault || Object.entries(next.state).every(([name, value]) => before[name as keyof State] === value)) continue
    const key = JSON.stringify(next.state)
    if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, fault: undefined }
}

/** Plays one named order of actions. */
export const play = (path: (Action | Exclude<Action['do'], 'send' | 'look up'>)[], weaker?: Weaker) => path.reduce<{ state: State, answers: string[] }>((at, item) => {
  const action = (typeof item === 'string' ? { do: item } : item) as Action, next = step(at.state, action, weaker)
  assert.ok(next, action.do)
  return { state: next.state, answers: [...at.answers, next.answer] }
}, { state: start, answers: [] })
