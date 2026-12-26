import assert from 'node:assert/strict'
import test from 'node:test'

// Research Spike. A model of its decisions, not a check of the shipped guide.
// Sources: components/BO-55.md, reviews V1-55-A to V1-55-C and the V1-55-C row
// of methods.json.
// Domains: 3,000 sets of three linked notes with present or missing sources;
// 1,156 questions with up to two pieces of evidence; 64 changes of sources
// behind two claims.
export const contract = {
  owner: 'BO-55',
  scope: 'When evidence answers a question, what a reader of an old note is led to, and which claims a changed source opens again.',
  assumptions: [
    'A person judges whether a source supports a conclusion, and what kind of evidence the question needs.',
    'Repository history identifies the revision that a note cites.',
    'Each correction links from the old note to exactly one newer one.',
  ],
  invariants: [
    'A question is answered only by current evidence of the kind it needs. Agreement between weaker sources is not enough.',
    'Sources that contradict each other are both shown. Neither is dropped.',
    'Sources with the same conclusion but different assumptions stay open until the smallest disproof was tried.',
    'An old link leads to the last correction, with every note on the way, or to a named gap.',
    'A missing source makes the answer unverified, however good the note looks.',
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

export type Evidence = { kind: 'copy test' | 'screenshot', supports: boolean, assumes: 'p' | 'q', current: boolean }
export type Finding = { state: 'answered', supports: boolean } | { state: 'open', because: 'contradiction' | 'missing test' | 'untested assumption', next: 'look further' | 'stop' }
export function answer(evidence: readonly Evidence[], disproofTried: boolean, budget: boolean): Finding {
  const open = (because: 'contradiction' | 'missing test' | 'untested assumption'): Finding => ({ state: 'open', because, next: budget ? 'look further' : 'stop' })
  const valid = evidence.filter(item => item.current)
  if (valid.some(item => item.supports !== valid[0].supports)) return open('contradiction')
  if (!valid.some(item => item.kind === 'copy test')) return open('missing test')
  if (!disproofTried && valid.some(item => item.assumes !== valid[0].assumes)) return open('untested assumption')
  return { state: 'answered', supports: valid[0].supports }
}

export type Note = { next: number | null, source: boolean }
export type Trail = { pinned: number, trail: number[] } | { gap: 'note' | 'source' | 'circle', trail: number[] }
export function follow(notes: readonly Note[], from: number): Trail {
  const trail: number[] = []
  for (let at = from; ; ) {
    if (trail.includes(at)) return { gap: 'circle', trail }
    const note = notes[at]
    if (!note) return { gap: 'note', trail }
    trail.push(at)
    if (note.next === null) return note.source ? { pinned: at, trail } : { gap: 'source', trail }
    at = note.next
  }
}

export const reopen = (claims: readonly { rests: readonly string[] }[], changed: readonly string[]) =>
  claims.flatMap((claim, index) => claim.rests.some(source => changed.includes(source)) ? [index] : [])

const seen = (change: Partial<Evidence> = {}): Evidence => ({ kind: 'copy test', supports: true, assumes: 'p', current: true, ...change })

test('allowed: a current copy test answers, and an old link reaches its correction', () => {
  assert.deepEqual(answer([seen()], false, true), { state: 'answered', supports: true })
  assert.deepEqual(follow([{ next: 1, source: true }, { next: null, source: true }], 0), { pinned: 1, trail: [0, 1] })
})

test('refused: a screenshot, two agreeing screenshots, and a contradiction do not answer', () => {
  const picture = seen({ kind: 'screenshot' })
  assert.deepEqual(answer([picture], true, false), { state: 'open', because: 'missing test', next: 'stop' })
  assert.deepEqual(answer([picture, picture], true, true), { state: 'open', because: 'missing test', next: 'look further' })
  assert.deepEqual(answer([seen(), seen({ supports: false })], true, true), { state: 'open', because: 'contradiction', next: 'look further' })
  assert.deepEqual(answer([seen(), seen({ assumes: 'q' })], false, true), { state: 'open', because: 'untested assumption', next: 'look further' })
})

test('recovery: a removed source is a gap for every reader, and only its claims open again', () => {
  const notes = [{ next: 1, source: true }, { next: null, source: false }]
  assert.deepEqual(follow(notes, 0), { gap: 'source', trail: [0, 1] })
  assert.deepEqual(follow([notes[0], { next: null, source: true }], 0), { pinned: 1, trail: [0, 1] })
  assert.deepEqual(reopen([{ rests: ['old'] }, { rests: ['other'] }], ['old']), [0])
})

function checkFollows(rule: typeof follow) {
  let cases = 0
  // A next note can be none, any of the three, or one that does not exist.
  const links = [null, 0, 1, 2, 9]
  for (const a of links) for (const b of links) for (const c of links) for (let bits = 0; bits < 8; bits++) for (const from of [0, 1, 2]) {
    const next = [a, b, c], notes = next.map((link, index) => ({ next: link, source: Boolean(bits & 1 << index) }))
    // Three jumps are enough to leave the list, find an end or come back.
    const path = [from, ...[1, 2, 3].map(jumps => Array.from({ length: jumps }).reduce<number | null>(at => at === null || at === 9 ? at : next[at], from))]
    const ends = [0, 1, 2].filter(note => next[note] === null && path.includes(note)), lost = path.includes(9), result = rule(notes, from)
    if (ends.length) assert.deepEqual('pinned' in result ? result.pinned : result.gap, notes[ends[0]].source ? ends[0] : 'source')
    else assert.equal('gap' in result && result.gap, lost ? 'note' : 'circle')
    // Every step on the way is there, in order and once.
    assert.equal(result.trail[0], from)
    assert.equal(new Set(result.trail).size, result.trail.length)
    assert.ok(result.trail.every((note, index) => index === 0 || next[result.trail[index - 1]] === note))
    if (ends.length) assert.equal(result.trail.at(-1), ends[0])
    cases++
  }
  return cases
}

function checkAnswers(rule: typeof answer) {
  const pieces: (Evidence | null)[] = [null]
  for (const kind of ['copy test', 'screenshot'] as const) for (const supports of [false, true]) for (const assumes of ['p', 'q'] as const) for (const current of [false, true]) pieces.push({ kind, supports, assumes, current })
  let cases = 0
  for (const first of pieces) for (const second of pieces) for (const tried of [false, true]) for (const budget of [false, true]) {
    const evidence = [first, second].filter(item => item !== null), result = rule(evidence, tried, budget)
    const valid = evidence.filter(item => item.current), has = (test: (item: Evidence) => boolean) => valid.some(test)
    const mixed = has(item => item.supports) && has(item => !item.supports), split = has(item => item.assumes === 'p') && has(item => item.assumes === 'q')
    const settled = has(item => item.kind === 'copy test') && !mixed && (tried || !split)
    assert.equal(result.state, settled ? 'answered' : 'open')
    if (result.state === 'answered') assert.equal(result.supports, has(item => item.supports))
    else {
      assert.equal(result.next, budget ? 'look further' : 'stop')
      assert.ok({ contradiction: mixed, 'missing test': !has(item => item.kind === 'copy test'), 'untested assumption': split && !tried }[result.because])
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
    for (const [index, rests] of [first, second].entries()) assert.equal(result.includes(index), new Set([...rests, ...changed]).size < rests.length + changed.length)
    cases++
  }
  return cases
}

test('exhaustive: 3,000 note trails, 1,156 questions and 64 changed sources', () => {
  assert.deepEqual([checkFollows(follow), checkAnswers(answer), checkReopened(reopen)], [5 ** 3 * 8 * 3, 17 ** 2 * 4, 4 ** 3])
})

test('negative control: each check catches a real weaker rule', () => {
  const caught = (run: () => unknown) => assert.throws(run, assert.AssertionError)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(checkFollows((...input) => structuredClone(follow(...input))), 3000)
  assert.equal(checkAnswers((...input) => structuredClone(answer(...input))), 1156)
  // Stopping at the old note, or at the first correction.
  caught(() => checkFollows((notes, from) => follow(notes.map(note => ({ ...note, next: null })), from)))
  caught(() => checkFollows((notes, from) => { const next = notes[from].next; return next === null || !notes[next] ? follow(notes, from) : follow(notes.map((note, index) => index === next ? { ...note, next: null } : note), from) }))
  // Citing a note whose source is gone.
  caught(() => checkFollows((notes, from) => follow(notes.map(note => ({ ...note, source: true })), from)))
  // Counting votes, using old evidence, dropping a contradiction, or skipping the disproof.
  caught(() => checkAnswers((evidence, tried, budget) => answer(evidence.length > 1 ? evidence.map(item => ({ ...item, kind: 'copy test' })) : evidence, tried, budget)))
  caught(() => checkAnswers((evidence, tried, budget) => answer(evidence.map(item => ({ ...item, current: true })), tried, budget)))
  caught(() => checkAnswers((evidence, tried, budget) => { const result = answer(evidence, tried, budget); return result.state === 'open' && result.because === 'contradiction' ? { state: 'answered', supports: true } : result }))
  caught(() => checkAnswers((evidence, _tried, budget) => answer(evidence, true, budget)))
  // Opening every claim again.
  caught(() => checkReopened((claims, changed) => changed.length ? claims.map((_, index) => index) : []))
})
