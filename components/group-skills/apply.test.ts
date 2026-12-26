import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { applyPlan, restorePlan, type Installer } from './apply.ts'
import { diffTarget, type Observed, type Receipt } from './diff.ts'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const file = (path: string, text: string) => ({ path, sha256: hash(text), owners: ['plan'] })
const A = 'plan/SKILL.md', B = 'plan/guide.md', C = 'plan/old.md', N = 'plan/new.md'
const d1 = [file(A, 'a1'), file(B, 'b1'), file(C, 'c1')]
const d2 = [file(A, 'a2'), file(B, 'b2'), file(N, 'n2')]
const d3 = [file(A, 'a3'), file(B, 'b3')]
const old = { [A]: 'a1', [B]: 'b1', [C]: 'c1' }, updated = { [A]: 'a2', [B]: 'b2', [N]: 'n2' }

// Simulated native installer. Files are text in memory. before() runs ahead of
// each swap, so a test can edit a file, refuse or crash at an exact step.
function client(files: Record<string, string> = old, installed: Receipt | null = { client: 'codex', files: d1 }) {
  const disk = new Map(Object.entries(files)), links = new Set<string>(), gone = new Set<string>()
  const bytes = new Map(['a1', 'b1', 'c1', 'a2', 'b2', 'n2', 'a3', 'b3'].map(text => [hash(text), text]))
  const state = { receipt: installed, swaps: 0 }, log = new Set<string>()
  const hooks: { before?: (path: string, step: number) => void, after?: (path: string, step: number) => void } = {}
  const installer: Installer = {
    client: 'codex',
    async read(path) {
      const text = disk.get(path)
      return links.has(path) ? 'link' : text === undefined ? 'absent' : { sha256: hash(text) }
    },
    async has(sha256) { return bytes.has(sha256) && !gone.has(sha256) },
    async swap({ path, from, to }) {
      const step = ++state.swaps
      hooks.before?.(path, step)
      const text = disk.get(path)
      if (links.has(path) || (text === undefined ? null : hash(text)) !== from) return false
      if (to === null) disk.delete(path)
      else disk.set(path, bytes.get(to)!)
      log.add(JSON.stringify([path, from, to]))
      hooks.after?.(path, step)
      return true
    },
    async made({ path, from, to }) { return log.has(JSON.stringify([path, from, to])) },
    async receipt() { return structuredClone(state.receipt) },
    async record(next, before) {
      if (JSON.stringify(state.receipt) !== JSON.stringify(before)) return false
      state.receipt = structuredClone(next)
    },
  }
  function preview(desired: typeof d1) {
    const seen = new Map<string, Observed>()
    for (const { path } of [...desired, ...state.receipt?.files ?? []]) {
      const text = disk.get(path)
      seen.set(path, links.has(path) ? 'link' : text === undefined ? 'absent' : { sha256: hash(text) })
    }
    const result = diffTarget({ client: 'codex', desired, installed: state.receipt, target: { client: 'codex', files: seen } })
    assert.ok(result.error === undefined, JSON.stringify(result))
    return result
  }
  return { disk, links, gone, state, log, hooks, installer, preview, files: () => Object.fromEntries(disk) }
}

test('an approved update moves every file, then records what was read back', async () => {
  const c = client(), preview = c.preview(d2)
  const result = await applyPlan({ preview, desired: d2 }, c.installer)
  assert.deepEqual(result, { status: 'applied', receipt: { client: 'codex', files: d2 } })
  assert.deepEqual([c.files(), c.state.receipt], [updated, { client: 'codex', files: d2 }])
  // A second run of the same state moves nothing.
  const swaps = c.state.swaps
  assert.deepEqual(await applyPlan({ preview: c.preview(d2), desired: d2 }, c.installer), result)
  assert.equal(c.state.swaps, swaps)
  const fresh = client({}, null)
  assert.equal((await applyPlan({ preview: fresh.preview(d1), desired: d1 }, fresh.installer)).status, 'applied')
  assert.deepEqual(fresh.files(), old)
})

test('a base that changed after the preview moves no files', async () => {
  const c = client(), preview = c.preview(d2)
  c.disk.set(B, 'my edit')
  assert.deepEqual(await applyPlan({ preview, desired: d2 }, c.installer), { status: 'refused', reason: 'localEdit', at: [B] })
  c.disk.delete(B)
  assert.deepEqual(await applyPlan({ preview, desired: d2 }, c.installer), { status: 'refused', reason: 'previewChanged', at: [] })
  c.disk.set(B, 'b1')
  // Approval of d2 is not approval of d3.
  assert.deepEqual(await applyPlan({ preview, desired: d3 }, c.installer), { status: 'refused', reason: 'previewChanged', at: [] })
  assert.deepEqual([c.state.swaps, c.files(), c.state.receipt?.files], [0, old, d1])
})

test('two previews from d1: d2 lands and the stale d3 keeps d2 and its receipt', async () => {
  const c = client(), second = c.preview(d2), third = c.preview(d3)
  assert.equal((await applyPlan({ preview: second, desired: d2 }, c.installer)).status, 'applied')
  assert.deepEqual(await applyPlan({ preview: third, desired: d3 }, c.installer), { status: 'refused', reason: 'previewChanged', at: [] })
  assert.deepEqual([c.files(), c.state.receipt?.files], [updated, d2])
})

test('a partial d2 restores only managed files and leaves an edit alone', async () => {
  const c = client(), preview = c.preview(d2)
  // Step 3 fails. By then the user has edited A, which already holds d2.
  c.hooks.before = (_, step) => {
    if (step === 3) { c.disk.set(A, 'my edit'); throw new Error('disk full') }
  }
  assert.deepEqual(await applyPlan({ preview, desired: d2 }, c.installer), { status: 'restored', at: [N], left: [A] })
  assert.deepEqual([c.files(), c.state.receipt?.files], [{ ...old, [A]: 'my edit' }, d1])
})

test('an edit in the last moment is refused by the swap and the rest goes back', async () => {
  const c = client(), preview = c.preview(d2)
  c.hooks.before = (path, step) => { if (path === B && step === 2) c.disk.set(B, 'my edit') }
  assert.deepEqual(await applyPlan({ preview, desired: d2 }, c.installer), { status: 'restored', at: [B], left: [] })
  assert.deepEqual(c.files(), { ...old, [B]: 'my edit' })
})

test('a file that cannot be put back is named', async () => {
  const c = client(), preview = c.preview(d2)
  c.hooks.before = (_, step) => { if (step >= 2) throw new Error('disk gone') }
  assert.deepEqual(await applyPlan({ preview, desired: d2 }, c.installer), { status: 'restored', at: [B], left: [A] })
  assert.deepEqual([c.files(), c.state.receipt?.files], [{ ...old, [A]: 'a2' }, d1])
})

test('a lost reply on the last removal is found and undone', async () => {
  const c = client(), preview = c.preview(d2)
  c.hooks.after = (path, step) => { if (path === C && step === 4) throw new Error('reply lost') }
  assert.deepEqual(await applyPlan({ preview, desired: d2 }, c.installer), { status: 'restored', at: [C], left: [] })
  assert.deepEqual([c.files(), c.state.receipt?.files], [old, d1])
})

test('a file someone else gave the new bytes is never undone', async () => {
  const c = client(), preview = c.preview(d2)
  c.hooks.before = (path, step) => { if (step === 2) c.disk.set(path, 'b2') }
  assert.deepEqual(await applyPlan({ preview, desired: d2 }, c.installer), { status: 'restored', at: [B], left: [] })
  assert.deepEqual(c.files(), { ...old, [B]: 'b2' })

  // Without a log, a lost reply cannot be told apart from that, so a person looks.
  const k = client(), { made, ...plain } = k.installer
  k.hooks.after = (_, step) => { if (step === 2) throw new Error('reply lost') }
  assert.deepEqual(await applyPlan({ preview, desired: d2 }, plain), { status: 'restored', at: [B], left: [B] })
  assert.deepEqual([k.files(), await made?.({ path: B, from: hash('b1'), to: hash('b2') })], [{ ...old, [B]: 'b2' }, true])
})

test('a change by the caller during the update reaches neither the files nor the receipt', async () => {
  const c = client(), desired = structuredClone(d2), preview = c.preview(d2)
  c.hooks.after = (_, step) => { if (step === 4) desired[0].sha256 = hash('evil') }
  const running = applyPlan({ preview, desired }, c.installer)
  preview.stage.length = 0
  assert.deepEqual(await running, { status: 'applied', receipt: { client: 'codex', files: d2 } })
  assert.deepEqual([c.files(), c.state.receipt?.files], [updated, d2])

  const k = client(), saved = k.preview(d2), before = structuredClone(k.state.receipt)
  await k.installer.swap?.({ path: A, from: hash('a1'), to: hash('a2') })
  const back = restorePlan({ preview: saved, before }, k.installer)
  saved.stage.length = 0
  assert.deepEqual([await back, k.files()], [{ left: [] }, old])
})

test('files that differ at readback leave no receipt', async () => {
  const c = client(), preview = c.preview(d2)
  c.hooks.after = (_, step) => { if (step === 4) c.disk.set(N, 'changed') }
  assert.deepEqual(await applyPlan({ preview, desired: d2 }, c.installer), { status: 'restored', at: [N], left: [N] })
  assert.deepEqual([c.files(), c.state.receipt?.files], [{ ...old, [N]: 'changed' }, d1])

  // A kept file is read back too, although this update did not move it.
  const next = [file(A, 'a2'), file(B, 'b1'), file(C, 'c1')], k = client(), kept = k.preview(next)
  k.hooks.after = (_, step) => { if (step === 1) k.disk.set(B, 'my edit') }
  assert.deepEqual(await applyPlan({ preview: kept, desired: next }, k.installer), { status: 'restored', at: [B], left: [] })
  assert.deepEqual(k.files(), { ...old, [B]: 'my edit' })
})

test('a client without safe replacement needs a person, and lost old bytes stop the update', async () => {
  const c = client(), preview = c.preview(d2), { swap, ...plain } = c.installer
  assert.deepEqual(await applyPlan({ preview, desired: d2 }, plain), { status: 'refused', reason: 'manualAction', at: [A, B, N, C] })
  // Nothing to move, so no safe replacement is needed.
  assert.equal((await applyPlan({ preview: c.preview(d1), desired: d1 }, plain)).status, 'applied')
  for (const [text, path] of [['b1', B], ['n2', N], ['c1', C]]) {
    c.gone.clear()
    c.gone.add(hash(text))
    assert.deepEqual(await applyPlan({ preview, desired: d2 }, c.installer), { status: 'refused', reason: 'missingBundle', at: [path] })
  }
  assert.deepEqual([c.state.swaps, c.files()], [0, old])
  assert.deepEqual(await applyPlan({ preview, desired: d2 }, { ...c.installer, client: 'claude' }), { status: 'refused', reason: 'otherClient', at: ['claude'] })
})

test('after a crash the saved preview restores d1, then d2 can be tried again', async () => {
  const crashed = () => {
    const c = client(), preview = c.preview(d2)
    c.disk.set(A, 'a2')
    c.disk.set(N, 'n2')
    c.log.add(JSON.stringify([A, hash('a1'), hash('a2')])).add(JSON.stringify([N, null, hash('n2')]))
    return { ...c, preview, again: c.preview }
  }
  const back = crashed(), before = structuredClone(back.state.receipt)
  assert.deepEqual(await restorePlan({ preview: back.preview, before }, back.installer), { left: [] })
  assert.deepEqual(back.files(), old)

  const edited = crashed()
  edited.disk.set(A, 'my edit')
  assert.deepEqual(await restorePlan({ preview: edited.preview, before }, edited.installer), { left: [A] })
  assert.deepEqual(edited.files(), { ...old, [A]: 'my edit' })

  const on = crashed()
  assert.deepEqual(await restorePlan({ preview: on.preview, before }, on.installer), { left: [] })
  assert.equal((await applyPlan({ preview: on.again(d2), desired: d2 }, on.installer)).status, 'applied')
  assert.deepEqual(on.files(), updated)
  assert.equal(await restorePlan({ preview: on.preview, before }, on.installer), 'receiptChanged')
  assert.equal(await restorePlan({ preview: on.preview, before }, { ...on.installer, client: 'claude' }), 'otherClient')
  assert.deepEqual(on.files(), updated)
})

test('an unsaved receipt keeps the new files, and a lost save reply still counts', async () => {
  const c = client(), other = { client: 'codex', files: d3 }, desired = d2, { record } = c.installer
  const race = { ...c.installer, record: async (...args: Parameters<typeof record>) => { c.state.receipt = other; return record(...args) } }
  assert.deepEqual(await applyPlan({ preview: c.preview(d2), desired }, race), { status: 'receiptNotSaved' })
  assert.deepEqual([c.files(), c.state.receipt], [updated, other])

  const lost = client()
  const reply = { ...lost.installer, record: async (...args: Parameters<typeof record>) => { await lost.installer.record(...args); throw new Error('reply lost') } }
  assert.equal((await applyPlan({ preview: lost.preview(d2), desired }, reply)).status, 'applied')
})

test('a required user copy changes during the update, so only the managed file goes back', async () => {
  const desired = d2.slice(0, 2)
  // B was either never managed or replaced locally with the desired bytes.
  for (const files of [[d1[0]], d1.slice(0, 2)]) {
    const before = { client: 'codex', files }
    const c = client({ [A]: 'a1', [B]: 'b2' }, before), preview = c.preview(desired)
    const interrupted = { ...c.installer, async record() { throw Error('receipt interrupted') } }
    assert.deepEqual(await applyPlan({ preview, desired }, interrupted), { status: 'receiptNotSaved' })
    assert.deepEqual(await restorePlan({ preview, before }, c.installer), { left: [] })
    const restored = c.state.swaps
    c.hooks.after = (_, step) => { if (step === restored + 1) c.disk.set(B, 'user') }
    assert.deepEqual(await applyPlan({ preview, desired }, c.installer), { status: 'restored', at: [B], left: [] })
    assert.deepEqual([c.files(), c.state.receipt, c.state.swaps], [{ [A]: 'a1', [B]: 'user' }, before, restored + 2])

    c.disk.set(B, 'b2')
    const retry = await applyPlan({ preview: c.preview(desired), desired }, c.installer)
    assert.deepEqual(retry, { status: 'applied', receipt: { client: 'codex', files: [d2[0]] } })
  }
})

test('an edit equal to the new version is not recorded, and a later removal keeps it', async () => {
  const c = client({ ...old, [B]: 'b2' })
  const result = await applyPlan({ preview: c.preview(d2), desired: d2 }, c.installer)
  assert.ok(result.status === 'applied')
  assert.deepEqual(result.receipt.files, [file(A, 'a2'), file(N, 'n2')])
  assert.equal((await applyPlan({ preview: c.preview([]), desired: [] }, c.installer)).status, 'applied')
  assert.deepEqual(c.files(), { [B]: 'b2' })
})

test('a retained edit keeps its earlier record, and a user copy or link never gains one', async () => {
  const desired = [file(A, 'a2'), file(B, 'b1'), file(N, 'n2')], c = client({ [A]: 'a1', [B]: 'my edit', [N]: 'n2' })
  c.links.add(C)
  const result = await applyPlan({ preview: c.preview(desired), desired }, c.installer)
  assert.ok(result.status === 'applied')
  assert.deepEqual(result.receipt.files, [file(A, 'a2'), file(B, 'b1')])
  assert.deepEqual([c.files(), c.links.has(C)], [{ [A]: 'a2', [B]: 'my edit', [N]: 'n2' }, true])
})

test('bounded: every failure step and user edit during one update keeps the edit and a true receipt', async () => {
  // Four moves. One swap may fail before or after it takes effect, or never.
  // One file may be edited, deleted or given the new bytes before any step or
  // after the last one.
  const paths = [A, B, N, C], first = { client: 'codex', files: d1 }
  const failures = [null, ...[1, 2, 3, 4].flatMap(step => (['before', 'after'] as const).map(when => ({ step, when })))]
  const edits: (null | { path: string, text: string | null, step: number })[] = [null, ...paths.flatMap(path => ['my edit', null].flatMap(text => [1, 2, 3, 4, 5].map(step => ({ path, text, step }))))]
  for (const [path, text] of Object.entries(updated)) for (const step of [1, 2, 3, 4, 5]) edits.push({ path, text, step })
  let cases = 0, applied = 0
  for (const failure of failures) for (const edit of edits) {
    const c = client(), preview = c.preview(d2), about = JSON.stringify({ failure, edit })
    let edited = false
    const change = () => { edited = true; if (edit!.text === null) c.disk.delete(edit!.path); else c.disk.set(edit!.path, edit!.text) }
    c.hooks.before = (_, step) => {
      if (edit?.step === step) change()
      if (failure?.step === step && failure.when === 'before') throw new Error('stopped')
    }
    c.hooks.after = (_, step) => {
      if (edit?.step === 5 && step === 4) change()
      if (failure?.step === step && failure.when === 'after') throw new Error('stopped')
    }
    const result = await applyPlan({ preview, desired: d2 }, c.installer), files = c.files()
    cases++
    // N is not there before its move, so deleting it early is no edit.
    const early = edit && edit.step <= paths.indexOf(edit.path) + 1 && !(edit.path === N && edit.text === null)
    if (edited && (edit?.text === 'my edit' || early)) assert.equal(files[edit!.path], edit!.text ?? undefined, 'the edit stays ' + about)
    if (result.status === 'applied') {
      applied++
      assert.deepEqual([files, c.state.receipt], [updated, result.receipt], about)
    } else {
      assert.ok(result.status === 'restored', about)
      assert.deepEqual(c.state.receipt, first, about)
      // A file is named in left, back to its old bytes, or as the user left it.
      for (const path of paths) {
        const users = edited && edit?.path === path && files[path] === (edit.text ?? undefined)
        assert.ok(result.left.includes(path) || users || files[path] === (old as Record<string, string>)[path], about)
      }
    }
  }
  assert.equal(cases, 504)
  assert.ok(applied > 0 && applied < cases)

  // The process stops after any number of moves. Restore from the saved preview.
  const moves = [[A, 'a2'], [B, 'b2'], [N, 'n2'], [C, null]] as const
  let crashes = 0
  for (let done = 0; done <= 4; done++) for (const edit of [null, ...paths.map(path => ({ path, text: 'my edit' })), ...moves.map(([path, text]) => ({ path, text }))]) {
    const c = client(), preview = c.preview(d2)
    const put = (path: string, text: string | null) => { if (text === null) c.disk.delete(path); else c.disk.set(path, text) }
    for (const [path, text] of moves.slice(0, done)) {
      const from = (old as Record<string, string>)[path]
      c.log.add(JSON.stringify([path, from === undefined ? null : hash(from), text === null ? null : hash(text)]))
      put(path, text)
    }
    if (edit) put(edit.path, edit.text)
    // Writing the new bytes again over a finished move changes nothing.
    const kept = edit && (edit.text === 'my edit' || paths.indexOf(edit.path) >= done) ? edit : null
    const result = await restorePlan({ preview, before: first }, c.installer)
    assert.deepEqual(result, { left: kept ? [kept.path] : [] })
    const files: Record<string, string> = { ...old, ...(kept?.text ? { [kept.path]: kept.text } : {}) }
    if (kept?.text === null) delete files[kept.path]
    assert.deepEqual(c.files(), files)
    crashes++
  }
  assert.equal(crashes, 45)
})
