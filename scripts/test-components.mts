import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, posix, relative, sep } from 'node:path'
import { run } from 'node:test'

// Discover without importing anything. The repository checks already run
// Donate's .mjs tests. Do not follow links into a checkout or dependencies.
const unselected: string[] = []
function discover(dir: string): string[] {
  if (!lstatSync(dir).isDirectory()) throw Error('Expected a regular components directory')
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = posix.join(dir, entry.name)
    if (entry.isDirectory() && entry.name !== 'node_modules') return discover(path)
    if (entry.isFile() && /\.test\.m?ts$/.test(entry.name)) return [path]
    if (/\.test\.[cm]?[jt]sx?$/.test(entry.name)) {
      const registered = entry.isFile() && dir === 'components/donate' && entry.name.endsWith('.mjs') &&
        readFileSync('checks/donate.test.mjs', 'utf8').split('\n').includes("import '../" + path + "'")
      if (!registered) unselected.push(path)
    }
    return []
  })
}

const args = process.argv.slice(2)
const list = args.length === 1 && args[0] === '--list'
if (!list && args.length && (args[0] !== '--against' || args.length !== 2 || !args[1]))
  throw Error('Usage: node scripts/test-components.mts [--list | --against GOAL.json]')
const files = discover('components').sort()
if (unselected.length) throw Error('Unselected component tests: ' + JSON.stringify(unselected))
if (!files.length) throw Error('No component tests selected')
if (list) {
  for (const file of files) console.log('selected', JSON.stringify(file))
  process.exit(0)
}

// The fixture explicitly treats unavailable secondary managers as unverified.
// npm is required. No other skipped test can satisfy this job.
function optional(file: string, name: string, reason: unknown) {
  return file === 'components/group-testing/test/consumer.test.ts' && ['yarn', 'pnpm'].some(manager =>
    name === manager + ' installs the exact pack and loses only what a withheld service provides' &&
    reason === manager + ' is not usable here and stays unverified')
}

// The source identity is public. Never print paths outside the selection, Git
// metadata such as remotes, the environment, or the contents of a test file.
function revision() {
  const git = (...args: string[]) => execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args],
    { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'],
      env: { PATH: process.env.PATH, HOME: process.env.HOME, GIT_CONFIG_NOSYSTEM: '1', GIT_NO_LAZY_FETCH: '1' } }).trim()
  try {
    const here = realpathSync('.')
    if (dirname(import.meta.dirname) === here && realpathSync(git('rev-parse', '--show-toplevel')) === here) {
      return { revision: git('rev-parse', '--verify', 'HEAD'), clean: git('status', '--porcelain', '--ignored') === '' }
    }
  } catch { /* Exported tree or unavailable Git. Tests can still run. */ }
  return { revision: null, clean: false }
}

const fingerprint = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
// Bind an explicit candidate run to the exact plan bytes before starting.
if (args[1]) {
  const file = lstatSync(args[1])
  if (!file.isFile() || !file.size || file.size > 65536) throw Error('Expected a saved timing goal')
}
const goal = args[1] ? fingerprint(args[1]) : null
const runner = fingerprint(import.meta.filename)
const workload = createHash('sha256').update(runner)
for (const file of files) {
  const entry = JSON.stringify([file, fingerprint(file)])
  console.log('selected', entry)
  workload.update(entry)
}
const state = process.env.AIUR_CHECK_CACHE
const cache = state === 'warm' || state === 'cold' ? state : 'unknown'
const settings = { concurrency: 4, timeout: 90_000 }
const start = { format: 1, runner, goal, ...revision(), run: randomUUID(), files: files.length, workload: workload.digest('hex'),
  runtime: { node: process.version, platform: process.platform, arch: process.arch, parallelism: availableParallelism(), cache, ...settings },
  startedMs: Date.now() }
console.log('baseline', JSON.stringify(start))

const missing = new Set(files)
let passed = 0, failed = 0, skipped = 0, cancelled = 0, todo = 0, optionalSkips = 0
let finished = false, durationMs: number | null = null
const stream = run({ files, isolation: 'process', ...settings })
stream.on('test:pass', ({ file, name, skip, todo }) => {
  if (!skip && !todo) return
  const path = file && relative('.', file).split(sep).join('/')
  if (path && !todo && optional(path, name, skip)) optionalSkips++
  console.log('unverified', JSON.stringify({ path, name, skip, todo }))
})
stream.on('test:fail', ({ file, name, details }) => {
  console.error('failed', JSON.stringify({ file, name, error: details.error?.message }))
})
stream.on('test:summary', ({ file, counts, success, duration_ms }) => {
  if (!file) {
    durationMs = duration_ms
    finished = success
    return
  }
  const path = relative('.', file).split(sep).join('/')
  if (!missing.has(path)) throw Error('Unexpected or duplicate test summary for ' + path)
  // Node also reports an empty script as one passing file at the top level.
  // Only accept the nested test runner's counts for that exact file.
  if (counts.tests > 0) missing.delete(path)
  passed += counts.passed
  if (!('failed' in counts) || typeof counts.failed !== 'number') throw Error('Incomplete test counts for ' + path)
  failed += counts.failed
  skipped += counts.skipped
  cancelled += counts.cancelled
  todo += counts.todo
  console.log('result', JSON.stringify({ path, ...counts, observedMs: Date.now(), durationMs: duration_ms }))
})
process.exitCode = 1
stream.on('end', () => {
  const success = finished && passed > 0 && !failed && !cancelled && !todo && skipped === optionalSkips && !missing.size
  const endedMs = Date.now()
  const after = revision()
  console.log('components', JSON.stringify({ files: files.length, passed, failed, skipped, cancelled, todo,
    optionalSkips, missing: [...missing], durationMs, run: start.run, success, endedMs,
    clean: start.clean && after.clean && start.revision === after.revision }))
  if (success) process.exitCode = 0
})
stream.resume()
