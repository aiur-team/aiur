import assert from 'node:assert/strict'
import test from 'node:test'

// Research Spike. A model of its decisions, not a check of the shipped guide.
// Sources: components/BO-55.md, reviews V1-55-A to V1-55-C and the V1-55-C row
// of methods.json.
// Domains: 81,000 trails through three linked notes whose sources are as cited,
// changed or gone, and whose corrections may not name the old note;
// 1,156 questions with up to two pieces of evidence; 64 changes of sources
// behind two claims.
export const contract = {
  owner: 'BO-55',
  scope: 'When evidence answers a question, what a reader of an old note is led to, and which claims a changed source opens again.',
  assumptions: [
    'A person judges whether a source supports a conclusion, and what kind of evidence the question needs.',
    'Repository history tells whether the cited revision still exists and is what the address leads to now.',
    'Links are the only connection between notes. A link that only one side has can be wrong.',
  ],
  invariants: [
    'A question is answered only by current evidence of the kind it needs. Agreement between weaker sources is not enough.',
    'When sources contradict each other, one of each side is shown by its anchor. Neither is dropped.',
    'Sources with the same conclusion but different assumptions stay open until the smallest disproof was tried.',
    'An old link leads to the last correction, with every note on the way, or to a named gap. A correction counts only if it names the note that it corrects.',
    'A source that is gone, or that now leads to another revision than the cited one, makes the answer unverified.',
    'A changed source opens exactly the claims that rest on it.',
  ],
  progress: 'With budget left, an open question names the next thing to look for. Without budget it stops and stays open.',
  exclusions: [
    'Whether a source is good, a question is worth asking, or a disproof is the smallest one. A person judges that.',
    'Editing plans or tickets (BO-40), and whether real readers find the note. That needs the comparison in V1-55-C.',
  ],
  tickets: {
    'V1-55-A': 'answer: a screenshot alone leaves the copy question open and names the missing test.',
    'V1-55-B': 'follow and reopen: the old anchor leads to the correction, and only affected claims open again.',
    'V1-55-C': 'follow: two readers reach the same pinned revision, or the same gap when its source is gone.',
  },
} as const

export type Evidence = { anchor: string, kind: 'copy test' | 'screenshot', supports: boolean, assumes: 'p' | 'q', current: boolean }
type Next = 'look further' | 'stop'
export type Finding = { state: 'answered', supports: boolean } | { state: 'open', because: 'missing test' | 'untested assumption', next: Next } | { state: 'open', because: 'contradiction', next: Next, between: readonly [string, string] }
export function answer(evidence: readonly Evidence[], disproofTried: boolean, budget: boolean): Finding {
  const next = budget ? 'look further' : 'stop', open = (because: 'missing test' | 'untested assumption'): Finding => ({ state: 'open', because, next })
  const valid = evidence.filter(item => item.current)
  const yes = valid.filter(item => item.supports).map(item => item.anchor).sort(), no = valid.filter(item => !item.supports).map(item => item.anchor).sort()
  if (yes.length && no.length) return { state: 'open', because: 'contradiction', next, between: [yes[0], no[0]] }
  if (!valid.some(item => item.kind === 'copy test')) return open('missing test')
  if (!disproofTried && valid.some(item => item.assumes !== valid[0].assumes)) return open('untested assumption')
  return { state: 'answered', supports: valid[0].supports }
}

export type Note = { next: number | null, corrects: readonly number[], source: 'as cited' | 'changed' | 'gone' }
export type Trail = { pinned: number, trail: number[] } | { gap: 'note' | 'back link' | 'source changed' | 'source gone' | 'circle', trail: number[] }
export function follow(notes: readonly Note[], from: number): Trail {
  const trail: number[] = []
  for (let at = from; ; ) {
    if (trail.includes(at)) return { gap: 'circle', trail }
    const note = notes[at]
    if (!note) return { gap: 'note', trail }
    if (trail.length && !note.corrects.includes(trail.at(-1)!)) return { gap: 'back link', trail }
    trail.push(at)
    if (note.next === null) return note.source === 'as cited' ? { pinned: at, trail } : { gap: note.source === 'gone' ? 'source gone' : 'source changed', trail }
    at = note.next
  }
}

export const reopen = (claims: readonly { rests: readonly string[] }[], changed: readonly string[]) =>
  claims.flatMap((claim, index) => claim.rests.some(source => changed.includes(source)) ? [index] : [])

const seen = (change: Partial<Evidence> = {}): Evidence => ({ anchor: 'a', kind: 'copy test', supports: true, assumes: 'p', current: true, ...change })

const first: Note = { next: 1, corrects: [], source: 'gone' }, last: Note = { next: null, corrects: [0], source: 'as cited' }

test('allowed: a current copy test answers, and an old link reaches its correction', () => {
  assert.deepEqual(answer([seen()], false, true), { state: 'answered', supports: true })
  assert.deepEqual(follow([first, last], 0), { pinned: 1, trail: [0, 1] })
})

test('refused: a screenshot, two agreeing screenshots, and a contradiction do not answer', () => {
  const picture = seen({ kind: 'screenshot' })
  assert.deepEqual(answer([picture], true, false), { state: 'open', because: 'missing test', next: 'stop' })
  assert.deepEqual(answer([picture, picture], true, true), { state: 'open', because: 'missing test', next: 'look further' })
  assert.deepEqual(answer([seen(), seen({ anchor: 'b', supports: false })], true, true), { state: 'open', because: 'contradiction', next: 'look further', between: ['a', 'b'] })
  // The same two anchors are shown in any order.
  const three = [seen({ anchor: 'c' }), seen(), seen({ anchor: 'b', supports: false })]
  for (const list of [three, three.toReversed()]) assert.deepEqual(answer(list, true, true), { state: 'open', because: 'contradiction', next: 'look further', between: ['a', 'b'] })
  assert.deepEqual(answer([seen(), seen({ assumes: 'q' })], false, true), { state: 'open', because: 'untested assumption', next: 'look further' })
})

test('recovery: a removed source is a gap for every reader, and only its claims open again', () => {
  assert.deepEqual(follow([first, { ...last, source: 'gone' }], 0), { gap: 'source gone', trail: [0, 1] })
  // The address still works, but it leads to another revision than the note cites.
  assert.deepEqual(follow([first, { ...last, source: 'changed' }], 0), { gap: 'source changed', trail: [0, 1] })
  assert.deepEqual(follow([first, { ...last, corrects: [] }], 0), { gap: 'back link', trail: [0] })
  // The third note names the first one, but not the one that leads to it.
  assert.deepEqual(follow([first, { ...last, next: 2 }, last], 0), { gap: 'back link', trail: [0, 1] })
  assert.deepEqual(follow([first, { ...last, next: 9 }], 0), { gap: 'note', trail: [0, 1] })
  assert.deepEqual(follow([first, last], 0), { pinned: 1, trail: [0, 1] })
  assert.deepEqual(reopen([{ rests: ['old'] }, { rests: ['other'] }], ['old']), [0])
})

function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}

function checkFollows(rule: typeof follow) {
  let cases = 0
  // A next note can be none, any of the three, or one that does not exist.
  const links = [null, 0, 1, 2, 9], sources = ['as cited', 'changed', 'gone'] as const
  for (const next of choices(links, 3)) for (const source of choices(sources, 3)) for (let bits = 0; bits < 8; bits++) for (const from of [0, 1, 2]) {
    const named = (note: number) => Boolean(bits & 1 << note), result = rule(next.map((link, index) => ({ next: link, corrects: named(index) ? [0, 1, 2] : [], source: source[index] })), from)
    // All jumps from here, whether good or not. The trail is as many as are good.
    const jumps = [from], good = [from]
    for (let count = 0; count < 3; count++) jumps.push(next[jumps.at(-1)!] ?? 9)
    while (good.length < 4 && jumps[good.length] < 9 && !good.includes(jumps[good.length]) && named(jumps[good.length])) good.push(jumps[good.length])
    assert.deepEqual(result.trail, good, 'the trail is cut short or wrong')
    const end = good.at(-1)!, beyond = next[end]
    if ('pinned' in result) {
      assert.ok(result.pinned === end && beyond === null, 'stopped at an old note')
      assert.equal(source[end], 'as cited', 'cited a source that is not there')
    } else assert.equal(result.gap, beyond === null ? { 'as cited': 'none', changed: 'source changed', gone: 'source gone' }[source[end]] : beyond === 9 ? 'note' : good.includes(beyond) ? 'circle' : 'back link', 'wrong reason for the gap')
    cases++
  }
  return cases
}

function checkAnswers(rule: typeof answer) {
  const pieces: (Omit<Evidence, 'anchor'> | null)[] = [null]
  for (const kind of ['copy test', 'screenshot'] as const) for (const supports of [false, true]) for (const assumes of ['p', 'q'] as const) for (const current of [false, true]) pieces.push({ kind, supports, assumes, current })
  let cases = 0
  for (const first of pieces) for (const second of pieces) for (const tried of [false, true]) for (const budget of [false, true]) {
    const evidence = [first, second].flatMap((item, index) => item ? [{ ...item, anchor: ['a', 'b'][index] }] : []), result = rule(evidence, tried, budget)
    const valid = evidence.filter(item => item.current), has = (test: (item: Evidence) => boolean) => valid.some(test)
    const mixed = has(item => item.supports) && has(item => !item.supports), split = has(item => item.assumes === 'p') && has(item => item.assumes === 'q')
    const settled = has(item => item.kind === 'copy test') && !mixed && (tried || !split)
    assert.equal(result.state, settled ? 'answered' : 'open', 'answered too early or not at all')
    if (result.state === 'answered') assert.equal(result.supports, has(item => item.supports), 'the opposite answer')
    else {
      if (result.because === 'contradiction') assert.deepEqual(result.between.map(anchor => valid.find(item => item.anchor === anchor)?.supports), [true, false], 'a side of the contradiction is hidden')
      assert.equal(result.next, budget ? 'look further' : 'stop')
      assert.ok({ contradiction: mixed, 'missing test': !has(item => item.kind === 'copy test'), 'untested assumption': split && !tried }[result.because], 'wrong reason')
    }
    // Out of date evidence changes nothing, and neither does the order.
    assert.deepEqual(rule(valid, tried, budget), result)
    assert.deepEqual(rule(evidence.toReversed(), tried, budget), result)
    cases++
  }
  return cases
}

function checkReopened(rule: typeof reopen) {
  const sets = [[], ['x'], ['y'], ['x', 'y']]
  let cases = 0
  for (const first of sets) for (const second of sets) for (const changed of sets) {
    const result = rule([{ rests: first }, { rests: second }], changed)
    for (const [index, rests] of [first, second].entries()) assert.equal(result.includes(index), new Set([...rests, ...changed]).size < rests.length + changed.length, 'opened the wrong claims')
    cases++
  }
  return cases
}

test('exhaustive: 81,000 note trails, 1,156 questions and 64 changed sources', () => {
  assert.deepEqual([checkFollows(follow), checkAnswers(answer), checkReopened(reopen)], [5 ** 3 * 3 ** 3 * 8 * 3, 17 ** 2 * 4, 4 ** 3])
})

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (run: () => unknown, message: RegExp) => assert.throws(run, { name: 'AssertionError', message })
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(checkFollows((...input) => structuredClone(follow(...input))), 81000)
  assert.equal(checkAnswers((...input) => structuredClone(answer(...input))), 1156)
  assert.equal(checkReopened((...input) => structuredClone(reopen(...input))), 64)
  const change = (part: (note: Note, index: number) => Partial<Note>): typeof follow => (notes, from) => follow(notes.map((note, index) => ({ ...note, ...part(note, index) })), from)
  // Stopping at the old note, and leaving the last note out when the next one is missing.
  fails(() => checkFollows(change(() => ({ next: null }))), /stopped at an old note/)
  fails(() => checkFollows((notes, from) => { const result = follow(notes, from); return 'gap' in result && result.gap === 'note' && result.trail.length > 1 ? { ...result, trail: result.trail.slice(0, -1) } : result }), /the trail is cut short or wrong/)
  // Trusting a link that only the old note has.
  fails(() => checkFollows(change(() => ({ corrects: [0, 1, 2] }))), /the trail is cut short or wrong/)
  // Citing a source that is gone, or whatever its address leads to now.
  fails(() => checkFollows(change(note => ({ source: note.source === 'gone' ? 'as cited' : note.source }))), /cited a source that is not there/)
  fails(() => checkFollows(change(note => ({ source: note.source === 'changed' ? 'as cited' : note.source }))), /cited a source that is not there/)
  fails(() => checkFollows(change(note => ({ source: note.source === 'changed' ? 'gone' : note.source }))), /wrong reason for the gap/)
  // Counting votes, using old evidence, or skipping the disproof.
  fails(() => checkAnswers((evidence, tried, budget) => answer(evidence.length > 1 ? evidence.map(item => ({ ...item, kind: 'copy test' })) : evidence, tried, budget)), /answered too early/)
  fails(() => checkAnswers((evidence, tried, budget) => answer(evidence.map(item => ({ ...item, current: true })), tried, budget)), /answered too early/)
  fails(() => checkAnswers((evidence, _tried, budget) => answer(evidence, true, budget)), /answered too early/)
  // Dropping a contradiction, and naming only one side of it.
  fails(() => checkAnswers((evidence, tried, budget) => { const result = answer(evidence, tried, budget); return result.state === 'open' && result.because === 'contradiction' ? { state: 'answered', supports: true } : result }), /answered too early/)
  fails(() => checkAnswers((evidence, tried, budget) => { const result = answer(evidence, tried, budget); return result.state === 'open' && result.because === 'contradiction' ? { ...result, between: [result.between[0], result.between[0]] } : result }), /a side of the contradiction is hidden/)
  // Opening every claim again.
  fails(() => checkReopened((claims, changed) => changed.length ? claims.map((_, index) => index) : []), /opened the wrong claims/)
})
