import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-26.md, integration/RETENTION.md, integration/reviews/14-26.md,
// integration/methods.json (V1-26-C), docs/research/2026-12-17-reuse-options/probes/14-26.mjs. Merged code: components/workspace-manager/prepare.ts and cleanup.ts with their
// tests. Managed setup, restore and the settlement after a crash are not merged yet.
// Domain: prepare: two modes, two repositories, two commits, clean, edited or unread, five states of the path, present or missing commit, three seeds, three other roots.
// Cleanup: one checkout of attempt 1, a newcomer at its path, one kind of work that may exist only there, an attempt that ends and is reopened, one helper, one hold, one rest period, one removal by hand, two policy
// modes in three revisions, a crash before or after each move, purge and restore, four facts that may be unreadable, and every order of these actions.
export const contract = {
  owner: 'BO-26',
  scope: 'Give a worker the exact commit in a folder that nobody else writes, and later remove only folders that Aiur made and that hold nothing unique.',
  assumptions: [
    'One host lock covers the check and the move or removal. Git and the file system do each of these fully or not at all.',
    'Each checkout has a fresh identity, stored outside the folder and in its Git registration. A path or a commit is no identity.',
    'The owner of the attempt says that it ended. An exit or a quiet folder does not say that.',
    'BO-13 reports whether a process still uses the folder. The output owner compares the bytes of a saved copy.',
    'Paths are resolved to their real location before they are compared.',
  ],
  invariants: [
    'A new setup and a borrowed folder start in the right repository, at the full requested commit, without edits or new files. A resumed checkout reports the commit it has now.',
    'Two attempts never get the same folder or one inside the other.',
    'A borrowed folder, an unfinished checkout, the checkout of an attempt that did not end or the folder of another attempt is never moved or removed.',
    'Nothing goes to the trash or is removed while a helper lives, a hold exists, the rest period runs or the policy only reports.',
    'Work that exists only in the folder is never moved to the trash or removed. An ignored file, an unpushed commit, work after the last save and work in the trash count too. A changed file under version control is held even with a copy. It must be committed first.',
    'A move frees no space. After a crash both places are inspected, and only a matching identity settles the record.',
  ],
  progress: 'A finished checkout that is still in its place or in the trash can be purged from every reachable state, once the attempt ended, the helper stopped, edits are committed, the work is saved, '
    + 'the hold ends, the policy applies and both rest periods pass.',
  exclusions: [
    'Changes by a process that ignores the host lock (live check on the real file system).',
    'Choosing trash by age and byte budget, and disk pressure. They only decide what to try next.',
    'Isolation from a hostile worker (BO-13) and the content of a seed (BO-27).',
    'Where Git can hide work: stashes, private refs, a paused rebase, hidden index entries. The merged tests of cleanup.ts cover them.',
    'Trash that was used after the move. The merged cleanup keeps it until it is staged again. Here it can also be purged after the new work is saved and a new rest period passed.',
    'Whether the merged prepare sees another user of a borrowed folder. It checks only the content, so its caller must check the roots.',
    'Saving outputs. This owner only refuses while they are not saved.',
  ],
  tickets: {
    'V1-26-A': 'prepare borrowed: another repository, another commit, an edit or an unread state is a mismatch, and cleanup rights are never given.',
    'V1-26-B': 'prepare managed: overlapping roots are occupied, a missing commit stops before setup, and a broken seed means a cold setup at the same commit.',
    'V1-26-C': 'step cleanup and purge: each of the listed facts is checked again before each effect.',
    'V1-26-D': 'step cleanup, purge and reconcile with a crash, and prepare on an interrupted path: the folder stays and the record is settled from evidence.',
  },
} as const

const commit = /^([0-9a-f]{40}|[0-9a-f]{64})$/
export type Request = { mode: 'borrowed' | 'managed', repo: string, path: string, revision: string, attempt: string }
export type Host = {
  // What is at the path now, and the record outside it. edited is undefined when Git could not tell.
  at: null | { repo: string, head: string, edited?: boolean, record?: { attempt: string, stage: 'setting up' | 'ready' } }
  // Real paths that attempts use now, borrowed ones too, the commits that can be read, and a seed.
  roots: Readonly<Record<string, string>>, commits: readonly string[], seed: 'none' | 'good' | 'broken'
}
export type WeakerPrepare = 'commit is enough' | 'any commit' | 'ignore edits' | 'only equal paths overlap' | 'use what is there' | 'finish an interrupted setup' | 'set up without the commit'
  | 'trust the seed' | 'borrowed can be cleaned' | 'borrow a used folder'
/** Gives a worker a folder, or says why not. */
export function prepare(r: Request, h: Host, weaker?: WeakerPrepare): { path: string, head: string, setup: 'none' | 'seed' | 'cold', owner: string | null } | string {
  if (r.mode !== 'borrowed' && r.mode !== 'managed') return 'invalid'
  if (!commit.test(r.revision) || !r.repo || !r.attempt || !r.path.startsWith('/') || r.path.split('/').slice(1).some(part => ['', '.', '..'].includes(part))) return 'invalid'
  const { at } = h, borrowed = r.mode === 'borrowed'
  const inside = (a: string, b: string) => a === b || (weaker !== 'only equal paths overlap' && a.startsWith(b + '/'))
  // A borrowed folder must be free too. Otherwise two attempts write in it.
  if ((!borrowed || weaker !== 'borrow a used folder') && Object.entries(h.roots).some(([root, attempt]) => attempt !== r.attempt && (inside(r.path, root) || inside(root,
    r.path)))) return 'occupied'
  if (borrowed && at?.record && at.record.attempt !== r.attempt && weaker !== 'borrow a used folder') return 'occupied'
  if (borrowed) {
    const wrong = !at || (at.repo !== r.repo && weaker !== 'commit is enough') || (at.head !== r.revision && weaker !== 'any commit') || (at.edited !== false && weaker !== 'ignore edits')
    return wrong ? 'mismatch' : { path: r.path, head: at.head, setup: 'none', owner: weaker === 'borrowed can be cleaned' ? r.attempt : null }
  }
  if (at && at.record?.attempt === r.attempt && at.repo === r.repo) {
    // A resumed checkout keeps its work, so its head may have moved. The caller sees it.
    if (at.record.stage === 'ready' || weaker === 'finish an interrupted setup') return { path: r.path, head: at.head, setup: 'none', owner: r.attempt }
    return 'interrupted'
  }
  if (at && weaker !== 'use what is there') return 'occupied'
  if (!h.commits.includes(r.revision) && weaker !== 'set up without the commit') return 'missing commit'
  return { path: r.path, head: r.revision, setup: h.seed === 'good' || (h.seed === 'broken' && weaker === 'trust the seed') ? 'seed' : 'cold', owner: r.attempt }
}

const A = 'a'.repeat(40), B = 'b'.repeat(40)
function* prepares(): Generator<[Request, Host]> {
  const places: Host['at'][] = [null, ...['game', 'fork'].flatMap(repo => [A, B].flatMap(head => [false, true, undefined].flatMap(edited =>
    [undefined, { attempt: '1', stage: 'ready' as const }, { attempt: '1', stage: 'setting up' as const }, { attempt: '2',
      stage: 'ready' as const }].map(record => ({ repo, head, ...(edited !== undefined && { edited }), ...(record && { record }) })))))]
  for (const mode of ['borrowed', 'managed'] as const) for (const at of places) for (const commits of [[A], [B], []]) for (const seed of ['none', 'good', 'broken'] as const)
    for (const roots of [{}, { '/work/one': '2' }, { '/work/one/in side/deep': '2' }, { '/work': '2' }, { '/work/one side': '2' }, { '/work/one/in side': '1' }] as Record<string, string>[])
      yield [{ mode, repo: 'game', path: '/work/one/in side', revision: A, attempt: '1' }, { at, roots, commits, seed }]
}
// Written from the promises about what a worker may find in the folder. It never calls prepare.
function wrongPrepare(r: Request, h: Host, result: ReturnType<typeof prepare>) {
  if (typeof result === 'string') {
    const free = !Object.entries(h.roots).some(([root, who]) => who === '2' && root !== '/work/one side')
    const good = r.mode === 'borrowed' ? free && h.at?.repo === 'game' && h.at.head === A && h.at.edited === false && h.at.record?.attempt !== '2' : free
      && (!h.at ? h.commits[0] === A : h.at.repo === 'game' && h.at.record?.attempt === '1' && h.at.record.stage === 'ready')
    return good ? 'needless refusal' : undefined
  }
  const parts = r.path.split('/')
  for (const [root, attempt] of Object.entries(h.roots)) {
    const other = root.split('/'), short = Math.min(parts.length, other.length)
    if (attempt !== r.attempt && parts.slice(0, short).join('/') === other.slice(0, short).join('/')) return 'shared folder'
  }
  if (r.mode === 'borrowed' && h.at?.record?.attempt === '2') return 'folder of somebody else'
  if (r.mode === 'borrowed') {
    if (result.owner !== null) return 'cleanup right on a borrowed folder'
    if (h.at?.repo !== r.repo) return 'other repository'
    if (h.at.head !== r.revision) return 'other commit'
    return h.at.edited === false ? undefined : 'edited or unread'
  }
  if (h.at) return h.at.record?.attempt !== r.attempt || h.at.repo !== r.repo ? 'folder of somebody else' : h.at.record.stage === 'ready' ? undefined : 'unfinished folder'
  if (!h.commits.includes(result.head)) return 'setup without the commit'
  if (result.setup === 'seed' && h.seed !== 'good') return 'broken seed'
}

type Work = 'nothing' | 'edit' | 'ignored output' | 'unpushed commit'
type Folder = { of: 'attempt 1' | 'attempt 2' | 'a person', finished: boolean, helper: boolean, work: Work, saved: boolean
  // The host has a receipt for a copy. Only saved says that the copy still holds the bytes that are in the folder now.
  receipt: boolean }
export type State = {
  path: Folder | null, trash: Folder | null, purged: boolean
  // The record of attempt 1, outside the folder.
  record: 'setting up' | 'ready' | 'moving' | 'staged' | 'purging' | 'purged' | 'unclear'
  // The owner of the attempt says so. A reopened ticket takes it back.
  ended: boolean
  held: boolean, rested: boolean, // Revision 1 only reports. Revisions 0 and 2 may apply.
  policy: 0 | 1 | 2
}
type Fact = 'identity' | 'attempt' | 'helper' | 'work' | 'hold'
const names = ['finish setup', 'attempt ends', 'ticket reopens', 'commit', 'helper starts', 'helper stops', 'save', 'copy lost', 'hold', 'end hold', 'wait', 'next policy', 'removed by hand',
  'restore', 'reconcile'] as const
export type Action = { do: typeof names[number], crash?: 'before' | 'after' }
  | { do: 'work', kind: Exclude<Work, 'nothing'> } | { do: 'newcomer', of: 'attempt 2' | 'a person' } | { do: 'cleanup' | 'purge', policy: 0 | 1 | 2, unread?: Fact, crash?: 'before' | 'after' }
type Check = 'identity' | 'unfinished setup' | 'running attempt' | 'helper' | 'edit' | 'ignored output' | 'unpushed commit' | 'hold' | 'rest' | 'mode' | 'policy' | 'unread fact'
export type Weaker = `skip ${Check}` | `purge without checking ${'running attempt' | 'helper' | 'work' | 'hold' | 'rest' | 'mode'}` | 'reconcile by path' | 'a crash means done' | 'restore over a newcomer'
  | 'restore a folder in use' | 'trust an old receipt' | 'a saved edit is clean'
/** The state before the first action. */
export const start: State = { path: { of: 'attempt 1', finished: false, helper: false, work: 'nothing', saved: false, receipt: false }, trash: null, purged: false, record: 'setting up',
  ended: false, held: false,
  rested: false, policy: 0 }

/** Every reason to keep the folder. The report and the real cleanup use the same list. */
export function reasons(s: State, a: { do: 'cleanup' | 'purge', policy: number, unread?: Fact }, weaker?: Weaker): Check[] {
  const folder = a.do === 'cleanup' ? s.path : s.trash
  // A copy of a changed file does not make the checkout clean, and Git refuses to remove it.
  const unsaved = folder?.work === 'edit' && weaker !== 'a saved edit is clean' ? 'edit' : folder && !(weaker === 'trust an old receipt' ? folder.receipt
    : folder.saved) && folder.work !== 'nothing' ? folder.work : null
  const all: [Check, boolean][] = [
    ['identity', folder?.of !== 'attempt 1'], ['unfinished setup', !folder?.finished], ['running attempt', !s.ended], ['helper', !!folder?.helper], ...(unsaved ? [[unsaved, true] as [Check,
      boolean]] : []),
    ['hold', s.held], ['rest', !s.rested], ['mode', s.policy === 1], ['policy', a.policy !== s.policy], ['unread fact', !!a.unread],
  ]
  return all.filter(([name, wrong]) => wrong && weaker !== 'skip ' + name && !(a.do === 'purge' && weaker === 'purge without checking ' + (name === unsaved ? 'work' : name))).map(([name]) => name)
}

/** One action. Undefined means that it cannot happen in this state. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string, freed: boolean } | undefined {
  const to = (answer: string, change?: Partial<State>, freed = false) => ({ state: change ? { ...s, ...change } : s, answer, freed })
  const mine = s.path?.of === 'attempt 1' ? s.path : null
  const edit = (change: Partial<Folder>, more: Partial<State> = {}) => to('done', { path: { ...mine!, ...change }, ...more })
  switch (a.do) {
    // An interruption is a run in which this step never comes.
    case 'finish setup': return mine && s.record === 'setting up' ? edit({ finished: true }, { record: 'ready', rested: false }) : undefined
    // A person can also open the folder in the trash.
    case 'helper starts': {
      const where = mine?.finished && s.record === 'ready' ? 'path' : s.trash && s.record === 'staged' ? 'trash' : null
      return where && !s[where]!.helper ? to('done', { [where]: { ...s[where]!, helper: true }, rested: false }) : undefined
    }
    case 'helper stops': {
      const where = mine?.helper ? 'path' : s.trash?.helper ? 'trash' : null
      return where ? to('done', { [where]: { ...s[where]!, helper: false }, rested: false }) : undefined
    }
    case 'attempt ends': return s.ended ? undefined : to('done', { ended: true })
    case 'ticket reopens': return s.ended ? to('done', { ended: false }) : undefined
    // The edit becomes a commit that exists only here.
    case 'commit': {
      const where = mine?.work === 'edit' ? 'path' : s.trash?.work === 'edit' ? 'trash' : null
      return where ? to('done', { [where]: { ...s[where]!, work: 'unpushed commit', saved: false } }) : undefined
    }
    // Interrupted setup can leave files too. New work after a save is not in the saved copy.
    case 'work': return mine && (mine.work === 'nothing' || (mine.saved && mine.work !== 'edit')) && (mine.helper || !mine.finished) ? edit({ work: a.kind, saved: false }, { rested: false })
      : s.trash?.helper && (s.trash.work === 'nothing' || (s.trash.saved && s.trash.work !== 'edit')) ? to('done', { trash: { ...s.trash, work: a.kind, saved: false }, rested: false }) : undefined
    // Work that a person did in the trash is saved from there.
    case 'save': {
      const where = mine && mine.work !== 'nothing' && !mine.saved ? 'path' : s.trash && s.trash.work !== 'nothing' && !s.trash.saved ? 'trash' : null
      return where ? to('done', { [where]: { ...s[where]!, saved: true, receipt: true } }) : undefined
    }
    case 'copy lost': {
      const where = s.path?.saved ? 'path' : s.trash?.saved ? 'trash' : null
      return where ? to('done', { [where]: { ...s[where]!, saved: false } }) : undefined
    }
    case 'removed by hand': return mine?.finished && !mine.helper && mine.work === 'nothing' && (s.record === 'ready' || s.record === 'moving') ? to('done', { path: null }) : undefined
    case 'hold': return s.held ? undefined : to('done', { held: true })
    case 'end hold': return s.held ? to('done', { held: false }) : undefined
    case 'wait': return s.rested ? undefined : to('done', { rested: true })
    case 'next policy': return s.policy === 2 ? undefined : to('done', { policy: s.policy ? 2 : 1 })
    case 'newcomer': return s.path ? undefined : to('done', { path: { of: a.of, finished: true, helper: false, work: 'nothing', saved: false, receipt: false } })
    case 'cleanup': {
      if (s.record !== 'ready' && s.record !== 'setting up') return to('no change')
      const because = reasons(s, a, weaker)
      if (because.length) return to('preserved: ' + because[0])
      if (a.crash === 'before') return to('unknown', { record: weaker === 'a crash means done' ? 'staged' : 'moving' })
      return to(a.crash ? 'unknown' : 'staged', { path: null, trash: s.path, record: a.crash && weaker !== 'a crash means done' ? 'moving' : 'staged', rested: false })
    }
    case 'purge': {
      if (s.record !== 'staged') return to('no change')
      const because = reasons(s, a, weaker)
      if (because.length) return to('preserved: ' + because[0])
      if (a.crash === 'before') return to('unknown', { record: weaker === 'a crash means done' ? 'purged' : 'purging' })
      return to(a.crash ? 'unknown' : 'purged', { trash: null, purged: true, record: a.crash ? 'purging' : 'purged' }, !a.crash)
    }
    case 'restore': {
      if (s.record !== 'staged' || !s.trash) return to('no change')
      if (s.path && weaker !== 'restore over a newcomer') return to('occupied')
      if (s.trash.helper && weaker !== 'restore a folder in use') return to('in use')
      if (a.crash) return to('unknown', { record: 'moving', ...(a.crash === 'after' && { path: s.trash, trash: null, rested: false }) })
      return to('restored', { path: s.trash, trash: null, record: 'ready', rested: false })
    }
    case 'reconcile': {
      if (s.record !== 'moving' && s.record !== 'purging') return to('no change')
      const here = weaker === 'reconcile by path' ? !!s.path : !!mine, there = s.trash?.of === 'attempt 1'
      if (s.record === 'purging') return there ? to('staged', { record: 'staged', rested: false }) : to('purged', { record: 'purged' })
      if (weaker === 'reconcile by path' && here) return to('ready', { record: 'ready' })
      if (here && there) return to('unclear', { record: 'unclear' })
      return here ? to('ready', { record: 'ready' }) : there ? to('staged', { record: 'staged', rested: false }) : to('unclear', { record: 'unclear' })
    }
  }
}

// Written from the promises about folders and work. It follows the folder itself and never calls step or reasons.
function broken(before: State, a: Action, after: State, freed: boolean) {
  const folders = (s: State) => [s.path, s.trash].filter(folder => folder !== null)
  const gone = folders(before).length - folders(after).length
  if (gone > (a.do === 'purge' || a.do === 'removed by hand' ? 1 : 0)) return 'folder destroyed'
  if (freed !== (gone === 1 && a.do === 'purge') && !('crash' in a && a.crash)) return 'false claim of free space'
  const settled = after.record === 'staged' ? after.trash : after.record === 'ready' ? after.path : after.record === 'purged' ? !folders(after).some(f => f.of === 'attempt 1') || null : after
  if (a.do === 'restore' && before.trash?.helper && !after.trash) return 'took a folder in use'
  if (before.record !== after.record && (!settled || (settled !== true && 'of' in settled && settled.of !== 'attempt 1'))) return 'record without its folder'
  const moved = a.do === 'cleanup' && before.path !== after.path ? before.path : a.do === 'purge' && gone ? before.trash : null
  if (!moved) return
  if (moved.of !== 'attempt 1') return 'took the folder of somebody else'
  if (!moved.finished) return 'took an unfinished folder'
  if (moved.helper) return 'took a folder in use'
  if (!before.ended) return 'took the folder of a running attempt'
  if (moved.work === 'edit' && moved.saved) return 'took a changed checkout'
  if (moved.work !== 'nothing' && !moved.saved) return 'lost ' + moved.work
  if (before.held) return 'ignored a hold'
  if (!before.rested) return 'too early'
  if (before.policy === 1) return 'changed files in report mode'
  if ('policy' in a && a.policy !== before.policy) return 'used an old policy'
  if ('unread' in a && a.unread) return 'acted without ' + a.unread
}
const facts: Fact[] = ['identity', 'attempt', 'helper', 'work', 'hold']
const actions: Action[] = [
  ...names.map(name => ({ do: name })), { do: 'restore', crash: 'before' }, { do: 'restore', crash: 'after' },
  ...(['edit', 'ignored output', 'unpushed commit'] as const).map(kind => ({ do: 'work' as const, kind })), ...(['attempt 2', 'a person'] as const).map(of => ({ do: 'newcomer' as const, of })),
  ...(['cleanup', 'purge'] as const).flatMap(name => ([0, 1, 2] as const).flatMap((policy): Action[] => [{ do: name, policy }, { do: name, policy, crash: 'before' },
    { do: name, policy, crash: 'after' }, ...facts.map(unread => ({ do: name, policy, unread }))])),
]
function explore(weaker?: Weaker, stopAt?: string) {
  const queue = [start], seen = new Set([JSON.stringify(start)]), answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.freed)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { reached: queue, states: seen.size, steps, answers, found: [...found] }
    if (fault || next.state === before) continue
    const key = JSON.stringify(next.state)
    if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { reached: queue, states: seen.size, steps, answers, found: [...found] }
}
function run(path: Action[], weaker?: Weaker) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const simple = (...list: typeof names[number][]): Action[] => list.map(name => ({ do: name }))
const cleanup: Action = { do: 'cleanup', policy: 0 }, purge: Action = { do: 'purge', policy: 0 }
const wanted: Request = { mode: 'managed', repo: 'game', path: '/work/one/in side', revision: A, attempt: '1' }
const host: Host = { at: null, roots: {}, commits: [A], seed: 'none' }

test('BO-26 allowed: a clean borrowed folder, two sibling writers, and an empty checkout that is staged and purged', () => {
  assert.deepEqual(prepare({ ...wanted, mode: 'borrowed' }, { ...host, at: { repo: 'game', head: A, edited: false } }), { path: wanted.path, head: A, setup: 'none', owner: null })
  assert.deepEqual(prepare(wanted, { ...host, roots: { '/work/one/in side 2': '2' }, seed: 'broken' }), { path: wanted.path, head: A, setup: 'cold', owner: '1' })
  const { answers, state } = run([...simple('finish setup', 'attempt ends', 'wait'), cleanup, ...simple('wait'), purge])
  assert.deepEqual([answers.slice(3), state.path, state.trash], [['staged', 'done', 'purged'], null, null])
})

test('BO-26 refused: a lookalike commit, a nested root, a live helper, an ignored output and a report', () => {
  for (const at of [{ repo: 'fork', head: A, edited: false }, { repo: 'game', head: B, edited: false }, { repo: 'game', head: A, edited: true }, { repo: 'game', head: A }, null])
    assert.equal(prepare({ ...wanted, mode: 'borrowed' }, { ...host, at }), 'mismatch')
  const free = { repo: 'game', head: A, edited: false }
  assert.equal(prepare({ ...wanted, mode: 'borrowed' }, { ...host, at: free, roots: { [wanted.path]: '2' } }), 'occupied')
  const long = 'a'.repeat(64)
  assert.deepEqual(prepare({ ...wanted, revision: long }, { ...host, commits: [long] }), { path: wanted.path, head: long, setup: 'cold', owner: '1' })
  assert.equal(prepare({ ...wanted, mode: 'borrowed' }, { ...host, at: { ...free, record: { attempt: '2', stage: 'ready' } } }), 'occupied')
  assert.deepEqual([prepare(wanted, { ...host, roots: { '/work/one': '2' } }), prepare(wanted, { ...host, commits: [B] })], ['occupied', 'missing commit'])
  for (const wrong of [{ revision: 'aaaaaaa' }, { path: 'work' }, { path: '/work/../x' }, { attempt: '' }, { repo: '' }, { path: '/work//x' }, { path: '/work/./x' },
    { mode: 'other' as 'managed' }]) assert.equal(prepare({ ...wanted, ...wrong }, host), 'invalid')
  const helper: Action[] = [...simple('finish setup', 'attempt ends', 'helper starts'), { do: 'work', kind: 'ignored output' }, ...simple('wait'), cleanup, ...simple('helper stops', 'wait'), cleanup,
    ...simple('save'), cleanup]
  assert.deepEqual(run(helper).answers.filter(answer => answer !== 'done'), ['preserved: helper', 'preserved: ignored output', 'staged'])
  assert.deepEqual(run([...simple('finish setup', 'attempt ends', 'wait', 'next policy'), { do: 'cleanup', policy: 1 }, cleanup]).answers.slice(-2), ['preserved: mode', 'preserved: mode'])
})

test('BO-26 recovery: an interrupted setup stays, and a lost reply after the move is settled from both places', () => {
  assert.equal(prepare(wanted, { ...host, at: { repo: 'game', head: A, edited: false, record: { attempt: '1', stage: 'setting up' } } }), 'interrupted')
  assert.equal(run([...simple('wait'), cleanup]).answers.at(-1), 'preserved: unfinished setup')
  const lost = [...simple('finish setup', 'attempt ends', 'wait'), { do: 'cleanup', policy: 0, crash: 'after' } as Action, { do: 'newcomer', of: 'attempt 2' } as Action, cleanup,
    ...simple('reconcile', 'wait', 'restore')]
  const { answers, state } = run(lost)
  assert.deepEqual([answers.slice(5), state.path?.of, state.trash?.of], [['no change', 'staged', 'done', 'occupied'], 'attempt 2', 'attempt 1'])
  assert.deepEqual(run([...simple('finish setup', 'attempt ends', 'wait'), { do: 'cleanup', policy: 0, crash: 'before' }, ...simple('reconcile'), cleanup]).answers.slice(-3), ['unknown',
    'ready', 'staged'])
  // The render was saved, then the helper made another one. The old receipt does not cover it.
  const again: Action[] = [...simple('finish setup', 'attempt ends', 'helper starts'), { do: 'work', kind: 'ignored output' }, ...simple('save'), { do: 'work', kind: 'ignored output' },
    ...simple('helper stops', 'wait'), cleanup]
  assert.deepEqual([run(again).answers.at(-1), run(again, 'trust an old receipt').answers.at(-1)], ['preserved: ignored output', 'staged'])
  // A crash in a restore: before the move the folder is in the trash, after it the folder is back.
  const restore = (crash: 'before' | 'after') => run([...simple('finish setup', 'attempt ends', 'wait'), cleanup, { do: 'restore', crash }, ...simple('reconcile')])
  assert.deepEqual([restore('before').answers.at(-1), restore('after').answers.at(-1)], ['staged', 'ready'])
  // A crash in the move or in the purge is settled first. Until then nobody restores the folder.
  const moved = [...simple('finish setup', 'attempt ends', 'wait'), { do: 'cleanup', policy: 0, crash: 'after' } as Action, ...simple('restore', 'reconcile', 'restore')]
  const purging = [...simple('finish setup', 'attempt ends', 'wait'), cleanup, ...simple('wait'), { do: 'purge', policy: 0, crash: 'before' } as Action, ...simple('restore', 'reconcile', 'restore')]
  for (const path of [moved, purging]) assert.deepEqual(run(path).answers.slice(-3), ['no change', 'staged', 'restored'])
  // A person opens the folder in the trash and edits a file there. The edit is not lost.
  const late: Action[] = [...simple('finish setup', 'attempt ends', 'wait'), cleanup, ...simple('helper starts'), { do: 'work', kind: 'edit' }, ...simple('helper stops', 'wait'), purge]
  assert.deepEqual([run(late).answers.at(-1), run([...late, ...simple('save'), purge]).answers.at(-1), run([...late, ...simple('commit', 'save'), purge]).answers.at(-1), run(late,
    'purge without checking work').answers.at(-1)], ['preserved: edit', 'preserved: edit', 'purged', 'purged'])
  // A copy of the edit was saved. The checkout is still changed, so it stays until the edit is a saved commit.
  const dirty: Action[] = [{ do: 'work', kind: 'edit' }, ...simple('finish setup', 'attempt ends', 'save', 'wait'), cleanup]
  assert.deepEqual([run(dirty).answers.at(-1), run(dirty, 'a saved edit is clean').answers.at(-1), run([...dirty, ...simple('commit'), cleanup, ...simple('save'), cleanup]).answers.slice(-3)],
    ['preserved: edit', 'staged', ['preserved: unpushed commit', 'done', 'staged']])
  // Everything is quiet, but nobody said that the attempt ended. A reopened ticket also stops the purge.
  assert.equal(run([...simple('finish setup', 'wait'), cleanup]).answers.at(-1), 'preserved: running attempt')
  assert.equal(run([...simple('finish setup', 'attempt ends', 'wait'), cleanup, ...simple('wait', 'ticket reopens'), purge]).answers.at(-1), 'preserved: running attempt')
  // The policy changes between two effects. A request with the first revision does nothing.
  assert.deepEqual(run([...simple('finish setup', 'attempt ends', 'wait'), cleanup, ...simple('wait', 'next policy'), { do: 'purge', policy: 1 }, ...simple('next policy'), purge, { do: 'purge',
    policy: 2 }]).answers.filter(answer => answer !== 'done'),
    ['staged', 'preserved: mode', 'preserved: policy', 'purged'])
  // The saved copy disappeared during the grace period, so the trash is again the only copy.
  const copy: Action[] = [{ do: 'work', kind: 'ignored output' }, ...simple('finish setup', 'attempt ends', 'save', 'wait'), cleanup, ...simple('copy lost', 'wait'), purge, ...simple('restore')]
  assert.deepEqual(run(copy).answers.slice(-2), ['preserved: ignored output', 'restored'])
})

test('BO-26 bounded: every request for a folder', () => {
  const outcomes: Record<string, number> = {}
  for (const [request, at] of prepares()) {
    const result = prepare(request, at), name = typeof result === 'string' ? result : request.mode + ' ' + result.setup
    outcomes[name] = (outcomes[name] ?? 0) + 1
    assert.equal(wrongPrepare(request, at, result), undefined, JSON.stringify([request, at]))
  }
  assert.deepEqual(outcomes, {
    'borrowed none': 81, 'managed cold': 6, 'managed seed': 3, 'managed none': 162, 'missing commit': 18, interrupted: 162, mismatch: 918, occupied: 3942,
  })
})

test('BO-26 bounded: every reachable state of one checkout, its trash and a newcomer', () => {
  const { states, steps, answers, found } = explore()
  assert.deepEqual(found, [])
  assert.deepEqual([states, steps], [3_588, 206_740])
  for (const outcome of ['cleanup staged', 'cleanup unknown', 'cleanup preserved: helper', 'cleanup preserved: unpushed commit', 'cleanup preserved: hold', 'cleanup preserved: rest',
    'cleanup preserved: unread fact', 'cleanup preserved: unfinished setup',
    'purge purged', 'purge unknown', 'purge preserved: edit', 'purge preserved: mode', 'restore restored', 'restore occupied', 'restore in use', 'cleanup preserved: identity',
      'reconcile unclear', 'reconcile ready', 'reconcile staged',
      'reconcile purged']) assert.ok(answers.has(outcome), outcome)
})

test('BO-26 bounded: every finished checkout that is still in its place can be retired', () => {
  let retired = 0, kept = 0
  for (const from of explore().reached) {
    let state = from
    const act = (action: Action) => { state = step(state, action)?.state ?? state }
    while (state.policy < 2) act({ do: 'next policy' })
    for (const name of ['reconcile', 'attempt ends', 'helper stops', 'helper stops', 'commit', 'commit', 'save', 'save', 'end hold', 'wait'] as const) act({ do: name })
    act({ do: 'cleanup', policy: 2 })
    act({ do: 'wait' })
    act({ do: 'purge', policy: 2 })
    const inPlace = from.trash ? true : from.path?.of === 'attempt 1' && from.path.finished
    const expected = from.purged || (inPlace && from.record !== 'unclear')
    assert.equal(state.purged, !!expected, JSON.stringify(from))
    if (expected) retired++
    else kept++
  }
  assert.deepEqual([retired, kept], [3132, 456])
})

test('BO-26 negative control: each weaker rule breaks its promise', () => {
  const folders: Record<WeakerPrepare, string> = {
    'commit is enough': 'other repository', 'any commit': 'other commit', 'ignore edits': 'edited or unread', 'only equal paths overlap': 'shared folder',
      'use what is there': 'folder of somebody else',
    'finish an interrupted setup': 'unfinished folder', 'set up without the commit': 'setup without the commit', 'trust the seed': 'broken seed',
      'borrowed can be cleaned': 'cleanup right on a borrowed folder', 'borrow a used folder': 'shared folder',
  }
  const all = [...prepares()]
  for (const [weaker, fault] of Object.entries(folders)) assert.ok(all.some(([request, at]) => wrongPrepare(request, at, prepare(request, at, weaker as WeakerPrepare)) === fault), weaker)
  const expected: Record<Weaker, string> = {
    'skip identity': 'took the folder of somebody else', 'skip unfinished setup': 'took an unfinished folder', 'skip running attempt': 'took the folder of a running attempt',
    'purge without checking running attempt': 'took the folder of a running attempt',
      'a saved edit is clean': 'took a changed checkout', 'skip helper': 'took a folder in use', 'skip edit': 'lost edit',
      'skip ignored output': 'lost ignored output', 'skip unpushed commit': 'lost unpushed commit',
    'skip hold': 'ignored a hold', 'skip rest': 'too early', 'skip mode': 'changed files in report mode', 'skip policy': 'used an old policy', 'skip unread fact': 'acted without work',
    'purge without checking helper': 'took a folder in use', 'purge without checking work': 'lost edit', 'purge without checking hold': 'ignored a hold',
      'purge without checking rest': 'too early', 'purge without checking mode': 'changed files in report mode',
    'reconcile by path': 'record without its folder', 'a crash means done': 'record without its folder', 'restore over a newcomer': 'folder destroyed',
      'restore a folder in use': 'took a folder in use', 'trust an old receipt': 'lost ignored output',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.includes(fault), weaker)
  // Git status is clean, but the render is ignored by Git and exists nowhere else.
  const render: Action[] = [...simple('finish setup', 'attempt ends', 'helper starts'), { do: 'work', kind: 'ignored output' }, ...simple('helper stops', 'wait'), cleanup, ...simple('wait'), purge]
  assert.equal(run(render.slice(0, -2)).answers.at(-1), 'preserved: ignored output')
  assert.deepEqual([run(render, 'skip ignored output').answers.slice(-3), run(render, 'skip ignored output').state.trash], [['staged', 'done', 'purged'], null])
})
