import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { chmod, mkdir, mkdtemp, open, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { readEvidence, type Storage } from './artifact.ts'
import { verify, type Receipt, type Requirement } from './verify.ts'

const sha256 = (bytes: string | Uint8Array) => 'sha256:' + createHash('sha256').update(bytes).digest('hex')
// The content claims a success and a trusted producer. Only the receipt around it counts.
const report = JSON.stringify({ result: 'success', producer: 'ci', kind: 'check' }).repeat(3000)
const upload: Receipt = { repo: 'owner/game', sha: 'B', kind: 'artifact', context: 'visual', producer: 'ci', attempt: 'a',
  result: 'success', order: 1, pr: 7, scopeHash: 'S', policyRev: 'P', checkRef: 'both-widths', digest: sha256(report) }
const { digest: _, ...bare } = upload
const design: Requirement = { kind: 'artifact', context: 'visual', producer: 'ci', scope: 'pr', checkRef: 'both-widths', digest: sha256(report) }

function verdict(evidence: Receipt[]) {
  const result = verify({ repo: 'owner/game', pr: 7, head: 'B', scopeHash: 'S', policyRev: 'P', required: [design], evidence, checksComplete: true })
  assert.ok(typeof result === 'object')
  return (['satisfied', 'missing', 'stale', 'failed', 'unknown'] as const).find(list => result[list].length)
}

/** Storage that answers with these parts and says that the file has this size. */
function memory(parts: unknown[], size = parts.reduce<number>((sum, part) => sum + (part as Uint8Array).length, 0), maxBytes = 1e6): Storage {
  return { maxBytes, async open() { return { size, chunks: (async function* () { yield* parts as Uint8Array[] })() } } }
}
const bytes = (text: string) => new TextEncoder().encode(text)

/** A content store in a folder. A missing file is absent. Every other fault is an error. */
function folder(dir: string): Storage & { asked: object[] } {
  const asked: object[] = []
  return { maxBytes: 1e6, asked, async open(file) {
    asked.push(file)
    const path = join(dir, file.digest.slice('sha256:'.length))
    const handle = await open(path).catch(error => { if (error.code === 'ENOENT') return null; throw error })
    if (!handle) return null
    const { size } = await handle.stat()
    await handle.close()
    return { size, chunks: createReadStream(path) }
  } }
}

async function published(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'evidence-')), tree = join(root, 'worker'), store = join(root, 'store')
  t.after(() => rm(root, { recursive: true, force: true }))
  await Promise.all([mkdir(tree), mkdir(store)])
  // Another process stands in for the worker host. It writes the report, publishes it and is gone, with its tree.
  const name = sha256(report).slice('sha256:'.length)
  execFileSync(process.execPath, ['--input-type=module', '--eval', `import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
    const [tree, store] = process.argv.slice(1); writeFileSync(tree, readFileSync(0)); copyFileSync(tree, store)`,
  join(tree, 'report.json'), join(store, name)], { input: report })
  await rm(tree, { recursive: true })
  return { store, path: join(store, name) }
}

test('a second host confirms the published report after the worker tree is gone', async t => {
  const { store } = await published(t), storage = folder(store)
  const given = { ...upload, path: '/worker/report.json', workerReport: { result: 'success' } }
  assert.deepEqual(await readEvidence(given, storage), { receipt: upload })
  assert.deepEqual(storage.asked, [{ repo: 'owner/game', digest: upload.digest }])
  assert.equal(verdict([(await readEvidence(upload, storage) as { receipt: Receipt }).receipt]), 'satisfied')
  // The same good bytes from another producer, with another kind or a failed result, prove nothing more.
  for (const [change, expected] of [[{ producer: 'upload' }, 'missing'], [{ kind: 'check' }, 'missing'], [{ result: 'failure' }, 'failed'], [{ sha: 'A' }, 'stale']] as const) {
    const reading = await readEvidence({ ...upload, ...change }, storage)
    assert.deepEqual(reading, { receipt: { ...upload, ...change } })
    assert.equal(verdict([(reading as { receipt: Receipt }).receipt]), expected)
  }
})

test('changed bytes are invalid, and missing or unreadable storage is unknown', async t => {
  const { store, path } = await published(t), storage = folder(store)
  for (const changed of [report.replace('success', 'failure'), report + ' ', report.slice(1), '']) {
    await writeFile(path, changed)
    assert.equal(await readEvidence(upload, storage), 'invalidEvidence')
  }
  await writeFile(path, report)
  assert.deepEqual(await readEvidence(upload, storage), { receipt: upload })
  await rename(path, path + '.away')
  const missing = await readEvidence(upload, storage)
  assert.deepEqual(missing, { receipt: { ...bare }, unknown: 'missing' })
  assert.equal(verdict([(missing as { receipt: Receipt }).receipt]), 'unknown')
  await mkdir(path)
  assert.deepEqual(await readEvidence(upload, storage), { receipt: { ...bare }, unknown: 'unreadable' })
  // Restored storage confirms the same receipt again.
  await rm(path, { recursive: true })
  await rename(path + '.away', path)
  await chmod(path, 0o444)
  assert.deepEqual(await readEvidence(upload, storage), { receipt: upload })
})

test('a broken download is never called changed, and a wrong size never confirms', async () => {
  const half = bytes(report.slice(0, 5000)), rest = bytes(report.slice(5000)), whole = report.length
  const reason = async (storage: Storage, change = {}) => {
    const result = await readEvidence({ ...upload, ...change }, storage)
    assert.ok(typeof result === 'object')
    assert.equal('digest' in result.receipt && result.receipt.digest !== undefined, result.unknown === undefined)
    return result.unknown
  }
  assert.equal(await reason(memory([half, rest])), undefined)
  assert.equal(await reason(memory([half], whole)), 'incomplete')
  assert.equal(await reason(memory([], whole)), 'incomplete')
  assert.equal(await reason(memory([half, rest, half], whole)), 'unreadable')
  assert.equal(await reason(memory([report], whole)), 'unreadable')
  for (const size of [NaN, -1, 1.5, undefined]) assert.equal(await reason({ ...memory([]), open: async () => ({ size: size as number, chunks: (async function* () { yield half })() }) }), 'unreadable')
  assert.equal(await reason({ maxBytes: 1e6, async open() { throw new Error('offline') } }), 'unreadable')
  assert.equal(await reason({ maxBytes: 1e6, async open() { return undefined as never } }), 'unreadable')
  assert.equal(await reason({ maxBytes: 1e6, async open() { return { size: whole, chunks: (async function* () { yield half; throw new Error('reset') })() } } }), 'unreadable')
  // The limit is checked before the first byte is read, and a missing limit is no limit that a file fits in.
  let started = 0
  for (const maxBytes of [whole - 1, NaN]) assert.equal(await reason({ maxBytes, async open() { return { size: whole, chunks: (async function* () { started++; yield half })() } } }), 'too large')
  assert.equal(started, 0)
  assert.equal(await reason(memory([half, rest], whole, whole)), undefined)
  // Without one exact digest there is nothing to compare, and the storage is not asked.
  const closed: Storage = { maxBytes: 1, open: async () => assert.fail('asked') }
  for (const digest of [undefined, '', 'D', upload.digest!.toUpperCase(), upload.digest!.slice(7), ' ' + upload.digest, upload.digest + '0', 'sha512:' + '0'.repeat(64), upload.digest + '\n', [upload.digest]])
    assert.equal(await reason(closed, { digest }), 'digest')
})

test('a receipt that changes during the read is judged as it was given', async () => {
  const given = { ...upload, producer: 'upload' }, storage = memory([bytes(report)])
  const reading = readEvidence(given, { ...storage, async open(file) { given.producer = 'ci'; given.digest = 'sha256:' + '0'.repeat(64); return storage.open(file) } })
  assert.deepEqual(await reading, { receipt: { ...upload, producer: 'upload' } })
})
