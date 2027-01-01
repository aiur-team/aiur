// Run one registered check in this checkout and write down which project files it read. Nothing leaves this machine.
// The record is evidence for the Scheduler, which alone decides whether work may continue.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { affectedBy } from '../../../scripts/ci/consumers.mts'
import { snapshot } from '../../../scripts/ci/revisions.mts'

/** The assigned files and their text. Null means that the file does not exist yet. */
export type Work = Record<string, string | null>
/**
 * What the Scheduler reads. Any gap means hold. No record at all is neither of the two, and it also means hold.
 * `state` is for people. `inconclusive` means that this run shows nothing about the product: permission mode also refuses good tests.
 * Only the ordinary suite can say that a test failed. `revision.clean` says whether everything was committed.
 */
export type Checks =
  | { ran: false, unaccounted: string[], state: 'none' }
  | { ran: true, checkout: string, command: string, work: string, reads: string[], gaps: string[],
    state: 'complete' | 'incomplete' | 'inconclusive', revision: { base: string, head: string, tree: string, clean: boolean }, selection: string[] }
/**
 * A trusted check of this project: a name and the exact test files. It takes no command and no option.
 * With an `operation` it belongs to one confirmed assignment and may run only that assignment's own tests.
 */
export type Check = { name: string, files: readonly string[], operation?: string }
/** Says whether CI would run this test file after a change of that input. */
export type Declared = (input: string, test: string) => boolean

/** The checks that a worker may record here. */
export const registered: readonly Check[] = [
  { name: 'telemetry', files: ['components/group-telemetry/examples/invocations.test.mts'] },
]

const script = /\.[cm]?[jt]sx?$/, caseFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/
/** A guide of a component. Instructions for agents have checks of their own in CI, so they are none. */
const guide = /^components\/(?!.*\/(?:AGENTS|CLAUDE|SKILL)\.md$).+\.md$/

/** The check of one confirmed assignment: exactly the test files among its files. Guides alone need none. */
export const assignedCheck = (operation: string, files: readonly string[]): Check =>
  ({ name: 'assigned', operation, files: files.filter(path => caseFile.test(path)).sort() })

const recorder = join(import.meta.dirname, 'check-reads.mts')
const sources = [recorder, import.meta.filename]
const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

/** The exact command as one comparable text. Another operation, file, Node version or recorder is another command. */
export const commandOf = ({ name, files, operation }: Check) =>
  JSON.stringify({ name, operation, files, node: process.version, recorder: sha(Buffer.concat(sources.map(path => readFileSync(path)))) })

/** Use CI's own graph and declared inputs, with the assigned texts as they are now. The graph reads the current folder, so call it there. */
export function ciInputs(work: Work, root: string): Declared {
  if (realpathSync('.') !== root) throw Error('Run this from the root of the checkout.')
  const tree = snapshot('HEAD')
  for (const [path, code] of Object.entries(work)) {
    if (code === null) tree.delete(path)
    else tree.set(path, { oid: 'assigned', code })
  }
  const affected = affectedBy(tree), found = new Map<string, Set<string>>()
  return (input, test) => {
    if (!tree.has(input)) return false
    if (!found.has(input)) found.set(input, affected([input]))
    return found.get(input)!.has(test)
  }
}

const git = (root: string, ...args: string[]) => execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args],
  // A variable such as GIT_DIR must not point to another checkout.
  { cwd: root, env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })

/** When each tracked or assigned file last changed, in the file system's own time. No other clock is compared with it. */
const stampsOf = (root: string, files: readonly string[]) => new Map([...files, ...git(root, 'ls-files', '-z').split('\0').filter(Boolean)]
  .map(path => [path, lstatSync(join(root, path), { bigint: true, throwIfNoEntry: false })?.ctimeNs]))

/** Everything that Git can tell about this checkout, also edits that nobody committed. */
function stateOf(root: string, asked: string) {
  const list = (...args: string[]) => git(root, ...args).split('\0').filter(Boolean)
  // A branch moves, and a short name can become unclear. Only the full commit is compared and saved.
  const base = git(root, 'rev-parse', '--verify', '--end-of-options', asked + '^{commit}').trim()
  const changed = [...new Set([...list('diff', '--name-only', '--no-renames', '-z', base), ...list('ls-files', '--others', '--exclude-standard', '-z')])].sort()
  const digests = changed.map(path => {
    const found = lstatSync(join(root, path), { throwIfNoEntry: false })
    return [path, found?.isFile() ? sha(readFileSync(join(root, path))) : found ? 'no file' : 'gone']
  })
  const [head, tree] = git(root, 'rev-parse', 'HEAD', 'HEAD^{tree}').trim().split('\n')
  // Git can be told to overlook a file. Its marks are small letters and S.
  const hidden = list('ls-files', '-v', '-z').filter(line => /^[a-zS] /.test(line)).map(line => line.slice(2))
  return { digests, changed, hidden, revision: { base, head, tree, clean: !list('status', '--porcelain', '-z').length } }
}

function readWork(root: string, files: readonly string[]): Work {
  return Object.fromEntries(files.map(path => {
    try { return [path, readFileSync(join(root, path), 'utf8')] } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [path, null]
      throw error
    }
  }))
}

/** Ways to open files without naming one: a list of a folder or of Git, and a name that is put together. Git's unmerged files are none of them here. */
const lists = /\b(?:readdir|opendir|glob|cp)(?:Sync)?\b|\bls-(?:files|tree)\b(?!', '--unmerged')/, unnamed = /(?<![\w-])\.md\b/
/**
 * Whether the text of a script can lead to this guide. CI's graph misses a read by a plain path, so the text decides too. It can say yes too often.
 * What treats every guide of the project alike, such as CI's check of all links or a test that copies the whole tree, does not count.
 */
function mayOpen(path: string, code: string, file: string) {
  const owner = file.split('/').slice(0, 2).join('/'), ends = ["'", '"', '`', '/*', '/$', "/'", '/"', '/`']
  const folders = file.split('/').map((_, i, parts) => parts.slice(0, i).join('/')).slice(2)
  // Another component can list a folder of this one only if it names that folder itself, not just a file in it.
  if (code.includes(file.slice('components/'.length)) || (lists.test(code) && folders.some(folder => ends.some(end => code.includes(folder + end))))) return true
  return path.startsWith(owner + '/') && (lists.test(code) || unnamed.test(code) || code.includes(basename(file)))
}

/** What keeps an assignment's own selection from being the whole check. */
function unselected(root: string, check: Check, work: Work, isDeclared: Declared) {
  const files = Object.keys(work), guides = files.filter(path => guide.test(path))
  if (!check.operation?.trim() || !isDeepStrictEqual(check, assignedCheck(check.operation, files))) return ['not the check of this assignment']
  const scripts = guides.length ? git(root, 'ls-files', '-z').split('\0').filter(path => script.test(path) && !files.includes(path) && lstatSync(join(root, path), { throwIfNoEntry: false })?.isFile()).map(path => ({ path, code: readFileSync(join(root, path), 'utf8') })) : []
  return [...check.files.length || (files.length && guides.length === files.length) ? [] : ['no test selected'],
    ...guides.filter(path => work[path] === null).map(path => 'no file ' + path),
    // Nobody ran it here, so nobody knows what else it needs.
    ...guides.flatMap(file => scripts.filter(({ path, code }) => (caseFile.test(path) && isDeclared(file, path)) || mayOpen(path, code, file)).map(({ path }) => 'not run: ' + path + ' can read ' + file))]
}

const maxOutput = 8 * 1024 * 1024
type Run = { reads: string[], gaps: string[] }
/** Run one test file as its own Node process. `node --test` would start another process that nobody watches. */
async function runFile(root: string, file: string, limitMs: number): Promise<Run> {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'check-'))), log = join(scratch, 'reads.jsonl')
  const gaps: string[] = []
  try {
    if (scratch.startsWith(root + sep)) return { reads: [], gaps: ['the scratch folder is inside the checkout'] }
    writeFileSync(log, '')
    // Node itself refuses programs, threads, native code and WASI. So an unseen start ends in an error, never in a complete record. That says nothing about the test itself.
    const limits = ['--permission', '--allow-fs-read=*', '--allow-fs-write=*']
    const child = spawn(process.execPath, [...limits, '--import', recorder, '--test-reporter=tap', join(root, file)], { cwd: root, timeout: limitMs, killSignal: 'SIGKILL',
      stdio: ['ignore', 'pipe', 'ignore'], env: { HOME: scratch, TMPDIR: scratch, AIUR_CHECK_READS: log, AIUR_CHECK_ROOT: root, AIUR_CHECK_SCRATCH: scratch } })
    let output = ''
    child.stdout.setEncoding('utf8').on('data', (text: string) => { if (output.length < maxOutput) output += text })
    const [code, signal] = await new Promise<[number | null, string | null]>((resolve, reject) => child.once('error', reject).once('close', (...end) => resolve(end)))
    if (signal) gaps.push('stopped ' + file)
    else if (code) gaps.push('no pass in this recording of ' + file)
    // Exit 0 alone is no test result.
    // Only the block at the very end is the runner's own count, and a skipped suite is missing there.
    const ended = /\n# tests (\d+)\n# suites \d+\n# pass (\d+)\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms [\d.]+\n$/.exec(output)
    if (output.length >= maxOutput || !ended || ended[1] !== ended[2] || ended[1] === '0' || /^ *(?:not )?ok \d+ .*[^\\]# (?:SKIP|TODO)\b/im.test(output)) gaps.push('no full count of passed tests in ' + file)

    const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as { read?: string, gap?: string, end?: number })
    if (lines.at(-1)?.end === undefined || lines.filter(({ end }) => end !== undefined).length !== 1) gaps.push('the record of ' + file + ' has no clean end')
    return { reads: lines.flatMap(({ read }) => read ?? []), gaps: [...gaps, ...lines.flatMap(({ gap }) => gap ?? [])] }
  } catch {
    return { reads: [], gaps: [...gaps, 'the record of ' + file + ' cannot be read'] }
  } finally { rmSync(scratch, { recursive: true, force: true }) }
}

/**
 * Run the check and describe what it read. It never throws for a bad check. Everything that it cannot account for is a gap,
 * also when all tests passed. It says nothing about later. Its user has to check that the unassigned files still have their text from `base`.
 * @param base - The commit on which the work was confirmed. Only the assigned files may differ from it.
 * @param files - The exact assigned files.
 * @param workDigest - The Scheduler's own digest of the assigned texts.
 */
export async function recordCheck(check: Check, { root, base, files, workDigest, declared, limitMs = 120_000 }: {
  root: string, base: string, files: readonly string[], workDigest: (work: Work) => string, declared: (work: Work, root: string) => Declared, limitMs?: number
}): Promise<Checks> {
  const checkout = realpathSync(root), command = commandOf(check)
  const stamps = stampsOf(checkout, files), before = stateOf(checkout, base), { base: start } = before.revision, work = readWork(checkout, files), isDeclared = declared(work, checkout)
  const reads = new Set<string>(), gaps = new Set<string>()
  if (check.operation !== undefined) for (const gap of unselected(checkout, check, work, isDeclared)) gaps.add(gap)
  else if (!check.files.length) gaps.add('no test selected')
  for (const path of before.changed) if (!files.includes(path)) gaps.add('another changed file ' + path)
  for (const path of before.hidden) gaps.add('hidden from Git ' + path)
  for (const file of check.files) {
    // This also refuses a path out of the checkout.
    if (stamps.get(file) === undefined) { gaps.add('no test ' + file); continue }
    const run = await runFile(checkout, file, limitMs)
    for (const gap of run.gaps) gaps.add(gap)
    for (const path of run.reads) {
      reads.add(path)
      if (!isDeclared(path, file)) gaps.add('undeclared ' + path)
    }
    if (!run.reads.includes(file)) gaps.add('no read of ' + file)
  }
  if (check.operation !== undefined) for (const path of files) if (!guide.test(path) && !reads.has(path)) gaps.add('not read by its tests: ' + path)
  const unclear = [...gaps].some(gap => /^(?:no pass|stopped|no full count|no test) /.test(gap))
  // An edit that somebody took back meanwhile still leaves another stamp.
  const after = stampsOf(checkout, files)
  for (const path of reads) if (stamps.get(path) !== after.get(path)) gaps.add('changed during the check ' + path)
  if (!isDeepStrictEqual(before, stateOf(checkout, start)) || !isDeepStrictEqual(work, readWork(checkout, files)) || command !== commandOf(check)) gaps.add('the checkout changed during the check')
  return { ran: true, checkout, command, work: workDigest(work), reads: [...reads].sort(), gaps: [...gaps].sort(),
    state: unclear ? 'inconclusive' : gaps.size ? 'incomplete' : 'complete', revision: before.revision, selection: [...check.files] }
}

/** Say on purpose that no check has run. Name everything earlier that nobody can account for. */
export const notYet = (unaccounted: string[] = []): Checks => ({ ran: false, unaccounted, state: 'none' })

/** Keep the record private and whole. Delete the old one before a new check, so that an interrupted run does not leave an earlier answer. */
export function saveChecks(file: string, checks: Checks) {
  const draft = file + '.tmp'
  rmSync(draft, { force: true })
  writeFileSync(draft, JSON.stringify(checks) + '\n', { flag: 'wx', mode: 0o600 })
  renameSync(draft, file)
}

/** Read a saved record. A missing, empty or damaged file is undefined. It never turns into "no check has run yet". */
export function loadChecks(file: string): Checks | undefined {
  try {
    const row = JSON.parse(readFileSync(file, 'utf8')), texts = (value: unknown) => Array.isArray(value) && value.every(one => typeof one === 'string')
    if (row?.ran === false) return texts(row.unaccounted) && row.state === 'none' ? row : undefined
    return row?.ran === true && [row.checkout, row.command, row.work].every(one => typeof one === 'string' && one) &&
      // Only a check that had no test to run can be complete without a read.
      texts(row.reads) && texts(row.gaps) && (row.state === 'complete' ? !row.gaps.length && !row.reads.length === !row.selection?.length
        : ['incomplete', 'inconclusive'].includes(row.state) && row.gaps.length) && texts(row.selection) &&
      [row.revision?.base, row.revision?.head, row.revision?.tree].every(one => typeof one === 'string' && one) && typeof row.revision.clean === 'boolean' ? row : undefined
  } catch { return undefined }
}
