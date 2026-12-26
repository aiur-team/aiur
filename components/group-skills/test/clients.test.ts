// A consumer of the skill package. It plans, compares and installs with the
// real functions, in two temporary client folders. The clients, the bundle
// store and the launcher are simulated.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import test, { type TestContext } from 'node:test'
import { applyPlan, type Installer } from '../apply.ts'
import { baseDigest, diffTarget, type Observed, type Receipt } from '../diff.ts'
import { planSkills, type Entry } from '../manifest.ts'

const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const GUIDE = 'shared/guide.md', HELPER = 'aiur-plan/helper.md', OWN = 'studio/animation-guide.md', PLAN = 'aiur-plan', REVIEW = 'aiur-review', PLAY = 'aiur-playtest'
// Plan and review share one guide. Only plan has a helper, and v2 adds a file.
function release(texts: Record<string, string>) {
  const files = new Map(Object.entries(texts).map(([path, text]) => [path, Buffer.from(text)]))
  const entry = (path: string, more: Partial<Entry> = {}): Entry => ({ id: path, path, sha256: hash(files.get(path)!), clients: ['codex', 'claude'], ...more })
  const parts = [...files.keys()].filter(path => !path.endsWith('SKILL.md')), needs = (paths: string[]) => paths.map(path => ({ id: path, sha256: hash(files.get(path)!) }))
  const skill = (action: string, paths: string[]) => entry(action + '/SKILL.md', { id: action, action, required: needs(paths) })
  return { files, manifest: [...parts.map(path => entry(path)), skill(PLAN, parts), skill(REVIEW, [GUIDE]), skill(PLAY, [])] }
}
const same = { [PLAN + '/SKILL.md']: 'plan', [REVIEW + '/SKILL.md']: 'review', [PLAY + '/SKILL.md']: 'playtest' }
const releases = { v1: release({ ...same, [GUIDE]: 'guide 1', [HELPER]: 'helper 1' }), v2: release({ ...same, [GUIDE]: 'guide 2', [HELPER]: 'helper 2', 'aiur-plan/new.md': 'new 2' }) }
type Version = keyof typeof releases
const store = new Map(Object.values(releases).flatMap(({ files }) => [...files.values()].map(bytes => [hash(bytes), bytes])))

async function clientRoot(t: TestContext, name: string) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'aiur-skills-')))
  t.after(() => rm(root, { recursive: true }))
  const files = join(root, 'skills'), saved = join(root, 'receipt.json'), at = (path: string) => join(files, path)
  await mkdir(files)
  // Fails the nth replacement when set.
  const state = { failAt: 0, swaps: 0 }
  async function read(path: string): Promise<Observed> {
    const found = await lstat(at(path)).catch(() => undefined)
    if (!found) return 'absent'
    if (found.isSymbolicLink()) return 'link'
    return found.isFile() ? { sha256: hash(await readFile(at(path))) } : 'other'
  }
  const receipt = async (): Promise<Receipt | null> => JSON.parse(await readFile(saved, 'utf8').catch(() => 'null'))
  const installer: Installer = {
    client: name, read, receipt,
    has: async sha256 => store.has(sha256),
    // One writer per test, so this compare and rename has no rival.
    async swap({ path, from, to }) {
      if (++state.swaps === state.failAt) throw new Error('disk full')
      const now = await read(path)
      if (from === null ? now !== 'absent' : typeof now !== 'object' || now.sha256 !== from) return false
      if (to === null) return rm(at(path)).then(() => true)
      await mkdir(dirname(at(path)), { recursive: true })
      if (!(await realpath(dirname(at(path))) + sep).startsWith(files + sep)) return false
      await writeFile(at(path) + '.part', store.get(to)!)
      await rename(at(path) + '.part', at(path))
      return true
    },
    async record(next, before) {
      if (JSON.stringify(await receipt()) !== JSON.stringify(before)) return false
      await writeFile(saved, JSON.stringify(next))
    },
  }
  async function contents() {
    const names = (await readdir(files, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)).sort()
    return Object.fromEntries(await Promise.all(names.map(async path => [path.slice(files.length + 1), await readFile(path, 'utf8')])))
  }
  async function write(path: string, text: string) {
    await mkdir(dirname(at(path)), { recursive: true })
    await writeFile(at(path), text)
  }
  // The digest a session needs for one skill. It includes the client name.
  async function target(skill: string) {
    const owned = (await receipt())?.files.filter(({ owners }) => owners.includes(skill)) ?? []
    return { paths: owned.map(({ path }) => path), digest: baseDigest(name, owned.map(({ path, sha256 }) => [path, { sha256 }])) }
  }
  return { name, files, state, installer, contents, write, target }
}
type Client = Awaited<ReturnType<typeof clientRoot>>

// Preview, let the user approve, then install for this client only.
export async function syncOneSkill(client: Client, version: Version, approve: (paths: string[]) => boolean = () => true) {
  const { installer, name } = client, { files, manifest } = releases[version]
  const plan = planSkills({ client: name, selected: [PLAN, REVIEW, PLAY], manifest, files, grants: new Set(manifest.map(({ id }) => id)), maxBytes: 1000 })
  if (!plan.stage) return plan
  const installed = await installer.receipt(), seen = new Map<string, Observed>()
  for (const { path } of [...plan.stage, ...installed?.files ?? []]) seen.set(path, await installer.read(path))
  const preview = diffTarget({ client: name, desired: plan.stage, installed, target: { client: name, files: seen } })
  if (preview.error) return preview
  if (!approve([...preview.stage, ...preview.release].map(({ path }) => path))) return { status: 'notApproved' as const }
  return applyPlan({ preview, desired: plan.stage }, installer)
}

// Simulated launcher. It loads a skill only when the files on disk match the
// target digest, and the proof it returns names exactly what was loaded.
type Proof = { skill: string, digest: string }
async function load({ name, installer, target }: Client, skill: string): Promise<Proof | 'unavailable'> {
  const { paths, digest } = await target(skill), seen: [string, Observed][] = []
  for (const path of paths) seen.push([path, await installer.read(path)])
  return paths.length && baseDigest(name, seen) === digest ? { skill, digest } : 'unavailable'
}
// A receipt alone is not enough. The files must still be what the proof names.
async function accepts(client: Client, proof: Proof | 'unavailable') {
  const now = proof === 'unavailable' ? proof : await load(client, proof.skill)
  return now !== 'unavailable' && proof !== 'unavailable' && now.digest === proof.digest
}
const texts = (version: Version) => Object.fromEntries([...releases[version].files].map(([path, bytes]) => [path, bytes.toString()]))

async function twoClients(t: TestContext) {
  const [a, b] = [await clientRoot(t, 'codex'), await clientRoot(t, 'claude')]
  await a.write(OWN, 'our own animation rules\r\n')
  for (const client of [a, b]) assert.equal((await syncOneSkill(client, 'v1') as { status: string }).status, 'applied')
  return { a, b, own: { [OWN]: 'our own animation rules\r\n' } }
}

test('A moves to v2 and back while B stays on v1 and the studio guide stays as it was', async t => {
  const { a, b, own } = await twoClients(t)
  const asked: string[][] = []
  assert.deepEqual(await syncOneSkill(a, 'v2', paths => { asked.push(paths); return false }), { status: 'notApproved' })
  assert.deepEqual(asked, [[HELPER, 'aiur-plan/new.md', GUIDE]])
  assert.deepEqual(await a.contents(), { ...texts('v1'), ...own })
  assert.equal((await syncOneSkill(a, 'v2') as { status: string }).status, 'applied')
  assert.deepEqual(await a.contents(), { ...texts('v2'), ...own })
  assert.deepEqual(await b.contents(), texts('v1'))
  assert.equal((await syncOneSkill(a, 'v1') as { status: string }).status, 'applied')
  assert.deepEqual(await a.contents(), { ...texts('v1'), ...own })
  assert.deepEqual(await b.contents(), texts('v1'))
})

test('a new shared guide ends the old proof for each skill that uses it, on that client only', async t => {
  const { a, b } = await twoClients(t), skills = [PLAN, REVIEW, PLAY]
  const proofs = { a: await Promise.all(skills.map(skill => load(a, skill))), b: await Promise.all(skills.map(skill => load(b, skill))) }
  const valid = (client: Client, list: (Proof | 'unavailable')[]) => Promise.all(list.map(proof => accepts(client, proof)))
  assert.deepEqual([await valid(a, proofs.a), await valid(b, proofs.b)], [[true, true, true], [true, true, true]])
  // The same bytes on the other client prove nothing here.
  assert.deepEqual(await valid(b, proofs.a), [false, false, false])
  await syncOneSkill(a, 'v2')
  assert.deepEqual([await valid(a, proofs.a), await valid(b, proofs.b)], [[false, false, true], [true, true, true]])
  assert.equal(await accepts(a, await load(a, REVIEW)), true)
  assert.notEqual(await load(b, PLAN), 'unavailable')
})

test('an edited helper stops the update and the edit stays', async t => {
  const { a, own } = await twoClients(t), proofs = [await load(a, PLAN), await load(a, REVIEW)]
  await a.write(HELPER, 'my helper')
  // The receipt is unchanged, but the old proof for plan ends with the edit.
  assert.deepEqual([await accepts(a, proofs[0]), await accepts(a, proofs[1])], [false, true])
  assert.deepEqual(await syncOneSkill(a, 'v2'), { error: 'localEdit', at: [HELPER] })
  assert.deepEqual(await a.contents(), { ...texts('v1'), ...own, [HELPER]: 'my helper' })
  // The session would not get the released helper, so plan is unavailable. Review is not affected.
  assert.equal(await load(a, PLAN), 'unavailable')
  assert.notEqual(await load(a, REVIEW), 'unavailable')
  await a.write(HELPER, 'helper 1')
  assert.equal(await accepts(a, proofs[0]), true)
  await a.write(HELPER, 'my helper')
  // The direct way, copying the release folder over it, loses the edit without a word.
  await cp((await twoClients(t)).b.files, a.files, { recursive: true })
  assert.equal((await a.contents())[HELPER], 'helper 1')
})

test('an update that fails halfway leaves v1 and its proof in use', async t => {
  const { a, own } = await twoClients(t), proof = await load(a, PLAN)
  a.state.failAt = a.state.swaps + 2
  assert.deepEqual(await syncOneSkill(a, 'v2'), { status: 'restored', at: ['aiur-plan/new.md'], left: [] })
  assert.deepEqual(await a.contents(), { ...texts('v1'), ...own })
  assert.equal(await accepts(a, proof), true)
  assert.equal((await syncOneSkill(a, 'v2') as { status: string }).status, 'applied')
})

test('bounded: after every order of up to three steps each client holds what was last installed there', async t => {
  type Step = 'a1' | 'a2' | 'b1' | 'b2' | 'edit'
  const steps: Step[] = ['a1', 'a2', 'b1', 'b2', 'edit']
  const { a, b, own } = await twoClients(t), start = await Promise.all([a, b].map(async client => ({ client, receipt: await client.installer.receipt() })))
  let histories = 0, refused = 0
  async function reset() {
    for (const { client, receipt } of start) {
      await rm(client.files, { recursive: true })
      await mkdir(client.files)
      for (const [path, text] of Object.entries({ ...texts('v1'), ...(client === a ? own : {}) })) await client.write(path, text)
      await client.installer.record(receipt!, await client.installer.receipt())
    }
  }
  async function walk(path: Step[]) {
    if (path.length) {
      histories++
      await reset()
      const holds = { a: 'v1' as Version, b: 'v1' as Version }, proofs = { a: await load(a, PLAN), b: await load(b, PLAN) }
      let edited = false
      for (const step of path) {
        if (step === 'edit') {
          edited = true
          await a.write(HELPER, 'my helper')
          continue
        }
        const which = step[0] as 'a' | 'b', version = step[1] === '1' ? 'v1' : 'v2', result = await syncOneSkill(which === 'a' ? a : b, version)
        if (which === 'a' && edited && version !== holds.a) {
          refused++
          assert.deepEqual(result, { error: 'localEdit', at: [HELPER] }, path.join())
        } else {
          assert.equal((result as { status: string }).status, 'applied', path.join())
          holds[which] = version
        }
      }
      assert.deepEqual(await a.contents(), { ...texts(holds.a), ...own, ...(edited ? { [HELPER]: 'my helper' } : {}) }, path.join())
      assert.deepEqual(await b.contents(), texts(holds.b), path.join())
      assert.deepEqual([await accepts(a, proofs.a), await accepts(b, proofs.b)], [!edited && holds.a === 'v1', holds.b === 'v1'], path.join())
    }
    if (path.length < 3) for (const step of steps) await walk([...path, step])
  }
  await walk([])
  assert.equal(histories, 5 + 25 + 125)
  assert.ok(refused > 0)
})
