import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { posix, relative, sep } from 'node:path'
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
if (args.length > 1 || args.length && args[0] !== '--list') {
  throw Error('Usage: node scripts/test-components.mts [--list]')
}
const files = discover('components').sort()
if (unselected.length) throw Error('Unselected component tests: ' + JSON.stringify(unselected))
if (!files.length) throw Error('No component tests selected')
for (const file of files) console.log('selected', JSON.stringify(file))
if (args.length) process.exit(0)

// The fixture explicitly treats unavailable secondary managers as unverified.
// npm is required. No other skipped test can satisfy this job.
function optional(file: string, name: string, reason: unknown) {
  return file === 'components/group-testing/test/consumer.test.ts' && ['yarn', 'pnpm'].some(manager =>
    name === manager + ' installs the exact pack and loses only what a withheld service provides' &&
    reason === manager + ' is not usable here and stays unverified')
}

const missing = new Set(files)
let passed = 0, failed = 0, skipped = 0, cancelled = 0, todo = 0, optionalSkips = 0
let finished = false
const stream = run({ files, isolation: 'process', concurrency: 4, timeout: 90_000 })
stream.on('test:pass', ({ file, name, skip, todo }) => {
  if (!skip && !todo) return
  const path = file && relative('.', file).split(sep).join('/')
  if (path && !todo && optional(path, name, skip)) optionalSkips++
  console.log('unverified', JSON.stringify({ path, name, skip, todo }))
})
stream.on('test:fail', ({ file, name, details }) => {
  console.error('failed', JSON.stringify({ file, name, error: details.error?.message }))
})
stream.on('test:summary', ({ file, counts, success }) => {
  if (!file) {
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
  console.log('result', JSON.stringify({ path, ...counts }))
})
process.exitCode = 1
stream.on('end', () => {
  console.log('components', JSON.stringify({ files: files.length, passed, failed, skipped, cancelled, todo,
    optionalSkips, missing: [...missing] }))
  if (finished && passed && !failed && !cancelled && !todo && skipped === optionalSkips && !missing.size) {
    process.exitCode = 0
  }
})
stream.resume()
