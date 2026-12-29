// Publication is offline. Only a maintainer refreshing the snapshot needs origin/v1.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dashboardSources } from './dashboard-source.mjs'
import { mirrorCheck } from './mirror-links.mjs'
import { checkApiSource } from './api-source.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const record = new URL('../v1-source.json', import.meta.url)
const review = 'docs/research/2026-12-15-aiur-v1-component-review'
const library = review + '/library'
const inputs = [
  'V1.md', 'docs/v1.mts', 'docs/spec/volunteer-agents.md', 'docs/spec/updates.md', 'docs/spec/aiur.md', 'docs/spec/verify.md',
  library + '/src/catalog.json', library + '/src/policies.json', library + '/src/home/trials.js',
  library + '/src/factory-trial.js', library + '/src/home/factories.js', 'docs/api.json'
]

function collect(dir) {
  for (const entry of readdirSync(root + dir, { withFileTypes: true })) {
    const path = dir + '/' + entry.name
    if (path === library) continue // The interactive research UI lives on main.
    if (entry.isDirectory()) collect(path)
    else inputs.push(path)
  }
}

// Compare the complete publication directories, including newly added files.
// Standalone proof harnesses and contributor research belong only on V1.
const directories = [review, 'docs/research/2026-12-17-reuse-options', 'docs/research/2026-12-17-volunteer-agents', 'docs/research/2026-12-23-coordination-overhead', 'docs/research/2026-12-27-v0-outcomes']
// Publish read-only Dashboard views and saved examples.
inputs.push('components/dashboard/pulls.ts', 'components/documentation-site/src/publication.ts')
inputs.push('components/verify/src/page.ts', 'components/verify/src/view.ts',
  'components/verify/src/page.css', 'components/verify/examples/public.json')
const vendor = 'components/vendor/v1/'
const vendored = new Set(dashboardSources)
function checkVendor(directory = '') {
  for (const file of readdirSync(root + vendor + directory, { withFileTypes: true })) {
    const path = directory + file.name
    if (file.isDirectory()) checkVendor(path + '/')
    else assert(file.isFile() && vendored.has('components/' + path), 'Unexpected Dashboard input ' + path)
  }
}
checkVendor()
inputs.push(...dashboardSources)
const sharedPaths = [...inputs, ...directories]
for (const dir of directories) collect(dir)
inputs.sort()
const checkLinks = mirrorCheck(inputs)

function snapshot(revision, compare) {
  assert.match(revision, /^[0-9a-f]{40}$/)
  const hash = createHash('sha256').update(revision + '\0')
  for (const path of inputs) {
    const local = root + (vendored.has(path) ? path.replace(/^components\//, vendor) : path)
    assert.ok(lstatSync(local).isFile(), 'Expected a regular file at ' + path)
    const data = readFileSync(local)
    if (/\.(?:md|html|svg)$/.test(path)) checkLinks(path, data.toString('utf8'))
    hash.update(path + '\0' + data.length + '\0').update(data)
    if (compare) {
      // Git blob IDs include the type and byte length. Verify untracked files too.
      const blob = createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex')
      assert.equal(compare.get(path), blob, 'Copy the reviewed version of ' + path + ' from origin/v1')
      compare.delete(path)
    }
  }
  if (compare) assert.deepEqual([...compare.keys()], [], 'Missing V1 publication inputs')
  return { revision, files: inputs.length, sha256: hash.digest('hex') }
}

if (process.argv.length === 3 && process.argv[2] === '--pin') {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  const revision = git('rev-parse', '--verify', 'refs/remotes/origin/v1^{commit}').trim()
  const tree = new Map()
  for (const entry of git('ls-tree', '-rz', revision, '--', ...sharedPaths).split('\0').filter(Boolean)) {
    const [meta, path] = entry.split('\t')
    assert.match(meta, /^100644 blob [a-f0-9]{40}$/)
    tree.set(path, meta.split(' ')[2])
  }
  const next = snapshot(revision, tree)
  const api = JSON.parse(readFileSync(root + 'docs/api.json', 'utf8'))
  const lock = JSON.parse(readFileSync(root + 'website/package-lock.json', 'utf8'))
  checkApiSource(git('ls-tree', '-rz', revision, '--', 'components'), api, lock.packages['node_modules/typescript'].version)
  writeFileSync(record, JSON.stringify(next, null, 2) + '\n')
} else {
  assert.equal(process.argv.length, 2, 'Expected no arguments or --pin')
}

// The docs bundle can contain only the public hourly totals, never the input timelines.
function checkActivity({ project, fromMs, untilMs, hours, ...rest }) {
  const count = n => Number.isSafeInteger(n) && n >= 0
  const hour = 3_600_000
  assert.ok(project === 'aiur' && count(fromMs) && untilMs === fromMs + 72 * hour && untilMs <= 8.64e15)
  assert.ok(Array.isArray(hours) && hours.length === 72)
  let merged = 0
  for (const [i, row] of hours.entries()) {
    assert.ok(count(row.open) && count(row.merged?.[0]))
    assert.deepEqual(row, { fromMs: fromMs + i * hour, open: row.open, merged: [row.merged[0]] })
    merged += row.merged[0]
  }
  assert.ok(count(merged))
  assert.deepEqual(rest, { repositories: [{ id: 'aiur-team/aiur', name: 'Aiur V1', merged }] })
}

checkActivity(JSON.parse(readFileSync(root + 'website/docs-app/components/v1-activity.json', 'utf8')))

const pin = JSON.parse(readFileSync(record, 'utf8'))
assert.deepEqual(snapshot(pin.revision), pin, 'V1 sources changed. Follow website/DOCUMENTATION.md before publishing.')
console.log('Verified ' + pin.files + ' V1 files at ' + pin.revision)
