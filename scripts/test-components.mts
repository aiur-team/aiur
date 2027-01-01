import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, posix, relative, sep } from 'node:path'
import { run } from 'node:test'

// Discover without importing anything. The repository checks already run
// Donate's .mjs tests. Do not follow links into a checkout or dependencies.
const componentTest = /\.test\.m?ts$|^components\/.+\/test\/.+\.spec\.m?ts$/
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/
const unselected: string[] = []
const donate: string[] = []
const donateChecks = ['checks/donate.test.mjs', 'checks/donate-pickup.test.mjs']
const imports = new Map<string, Set<string>>()
function discover(dir: string): string[] {
  if (!lstatSync(dir).isDirectory()) throw Error('Expected a regular components directory')
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = posix.join(dir, entry.name)
    if (entry.isDirectory() && entry.name !== 'node_modules') return discover(path)
    if ((catalog || focus) && entry.isFile() && /\.m?[jt]s$/.test(entry.name)) {
      // Index direct relative imports only. A consumer can call its producer
      // inside its implementation, even when its test imports only local code.
      const owner = path.split('/')[1]
      const key = testFile.test(entry.name) ? path : owner
      const matches = readFileSync(path, 'utf8').matchAll(/^import\s+[^;'"\x60]+?\s+from\s+['"](\.\.\/[^'"\n]+)['"]/gm)
      for (const match of matches) {
        const [root, slug] = posix.join(dir, match[1]).split('/')
        if (root !== 'components' || !slug || slug === owner) continue
        if (!imports.has(key)) imports.set(key, new Set())
        imports.get(key)!.add(slug)
      }
    }
    if (entry.isFile() && componentTest.test(path)) return [path]
    if (testFile.test(entry.name)) {
      // One registration only. A second one would run the same case twice.
      const registered = entry.isFile() && dir === 'components/donate' && entry.name.endsWith('.test.mjs') &&
        donateChecks.flatMap(check => existsSync(check) ? readFileSync(check, 'utf8').split('\n') : [])
          .filter(line => line === "import '../" + path + "'").length === 1
      if (registered) donate.push(path)
      else unselected.push(path)
    }
    return []
  })
}

const args = process.argv.slice(2)
const strict = args[0] === '--require-managers'
if (strict) args.shift()
const catalog = args.length === 1 && args[0] === '--catalog'
const list = args[0] === '--list'
if (list) args.shift()
const checks = args[0] === '--checks'
const selected = checks || args[0] === '--selected' ? args.slice(1) : undefined
const focus = args[0] === '--for' ? args[1] : undefined
const against = args[0] === '--against' ? args[1] : undefined
if (!selected && !catalog && args.length && (args.length !== 2 || !(focus && /^[a-z][a-z0-9-]*$/.test(focus) || against && !list)))
  throw Error('Usage: node scripts/test-components.mts --catalog or [--list] [--for SLUG | --selected FILE ...] or --against GOAL.json')

// The owning directory and its direct feature consumers form a focused run.
// Read import declarations as text. Neither listing nor selection loads code.
const all = discover('components').sort()
const suites = new Map<string, string[]>()
if (catalog || focus) {
  for (const file of [...all, ...donate].sort()) {
    const owner = file.split('/')[1]
    const slugs = new Set([owner, ...imports.get(file) ?? [], ...imports.get(owner) ?? []])
    for (const slug of slugs) {
      if (!suites.has(slug)) suites.set(slug, [])
      suites.get(slug)!.push(file)
    }
  }
}
const known = new Set([...all, ...donate])
if (checks) {
  known.clear()
  for (const file of selected ?? []) {
    if (/^(?:checks\/[\w-]+\.test\.mjs|scripts\/(?:api-docs|ci\/plan)\.test\.mts)$/.test(file)
       && lstatSync(file, { throwIfNoEntry: false })?.isFile()) known.add(file)
  }
}
if (selected && (new Set(selected).size !== selected.length || selected.some(file => !known.has(file))))
  throw Error('Expected distinct registered test paths')
const files = selected ?? (focus ? suites.get(focus) ?? [] : all)
const partial = Boolean(selected || focus)
if (unselected.length) throw Error('Unselected component tests: ' + JSON.stringify(unselected))
if (catalog) {
  for (const slug of [...suites.keys()].sort()) {
    const cases = suites.get(slug)!
    const features = cases.filter(path => {
      if (path.endsWith('/features.test.mts') || slug === 'donate') return true
      const direct = imports.get(path)
      return direct && (path.split('/')[1] === slug || direct.has(slug))
    })
    const examples = features.map(path => path.slice('components/'.length)).join('  ')
    console.log(slug.padEnd(23), cases.length, cases.length === 1 ? 'file ' : 'files', examples || 'Unit tests only')
  }
  process.exit(0)
}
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
if (against) {
  const file = lstatSync(against)
  if (!file.isFile() || !file.size || file.size > 65536) throw Error('Expected a saved timing goal')
}
const goal = against ? fingerprint(against) : null
const runner = fingerprint(import.meta.filename)
const workload = createHash('sha256').update(runner)
for (const file of files) {
  const entry = JSON.stringify([file, fingerprint(file)])
  console.log(partial ? 'focused-file' : 'selected', entry)
  workload.update(entry)
}
const state = process.env.AIUR_CHECK_CACHE
const cache = state === 'warm' || state === 'cold' ? state : 'unknown'
const settings = { concurrency: 4, timeout: 90_000 }
const start = { format: 1, runner, goal, ...revision(), run: randomUUID(), files: files.length, workload: workload.digest('hex'),
  runtime: { node: process.version, platform: process.platform, arch: process.arch, parallelism: availableParallelism(), cache, ...settings },
  startedMs: Date.now() }
// Partial selections cannot be mistaken for complete comparison evidence.
if (!partial) console.log('baseline', JSON.stringify(start))

const consumer = 'components/group-testing/test/consumer.test.ts'
const required = new Set(strict && files.includes(consumer) ? ['npm', 'yarn', 'pnpm'] : [])
const missing = new Set(files)
let passed = 0, failed = 0, skipped = 0, cancelled = 0, todo = 0, optionalSkips = 0
let finished = false, durationMs: number | null = null
const stream = run({ files, isolation: 'process', ...settings })
stream.on('test:pass', ({ file, name, skip, todo }) => {
  if (!skip && !todo) {
    if (required.size && file && relative('.', file).split(sep).join('/') === consumer) {
      for (const manager of required)
        if (name === manager + ' installs the exact pack and loses only what a withheld service provides') required.delete(manager)
    }
    if (partial && file && name !== file) console.log('passed', JSON.stringify(name))
    return
  }
  const path = file && relative('.', file).split(sep).join('/')
  if (path && !todo && optional(path, name, skip)) optionalSkips++
  console.log('unverified', JSON.stringify({ path, name, skip, todo }))
})
// Node wraps a failed shared hook once per case. Only pass on known categories, never the nested stack or page.
const browserFailures = new Set([
  'Browser protocol stalled', 'Browser protocol failed', 'Browser fixture missing', 'Browser fixture failed',
  'Browser fixture timed out', 'Browser startup failed', 'Browser transport closed',
])
stream.on('test:fail', ({ file, name, details }) => {
  const error = details.error
  const cause = error?.cause instanceof Error ? error.cause.message : undefined
  const known = cause && browserFailures.has(cause) && error?.message === 'failed running before hook'
  const path = file && relative('.', file).split(sep).join('/')
  console.error('failed', JSON.stringify({ file: path && files.includes(path) ? path : undefined, name,
    error: error?.message, cause: known ? cause : undefined }))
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
  if (!partial) console.log('result', JSON.stringify({ path, ...counts, observedMs: Date.now(), durationMs: duration_ms }))
})
process.exitCode = 1
stream.on('end', () => {
  if (required.size) console.error('Missing manager probes: ' + [...required].join(', '))
  const success = !required.size && finished && passed > 0 && !failed && !cancelled && !todo && skipped === optionalSkips && !missing.size
  const endedMs = Date.now()
  const after = revision()
  console.log(checks ? 'checks' : partial ? 'focused' : 'components', JSON.stringify({ files: files.length, passed, failed, skipped, cancelled, todo,
    optionalSkips, missing: [...missing], durationMs, run: start.run, success, endedMs,
    clean: start.clean && after.clean && start.revision === after.revision }))
  if (success) process.exitCode = 0
})
stream.resume()
