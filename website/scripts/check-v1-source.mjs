// Publication is offline. Only a maintainer refreshing the snapshot needs origin/v1.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const record = new URL('../v1-source.json', import.meta.url)
const review = 'docs/research/2026-12-15-aiur-v1-component-review'
const library = review + '/library'
const inputs = [
  'V1.md', 'docs/v1.mts', 'docs/spec/volunteer-agents.md', 'docs/spec/updates.md', 'docs/spec/aiur.md',
  library + '/src/catalog.json', library + '/src/policies.json', library + '/src/home/trials.js',
  library + '/src/factory-trial.js', library + '/src/home/factories.js'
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
const directories = [review, 'docs/research/2026-12-17-reuse-options', 'docs/research/2026-12-17-volunteer-agents', 'docs/research/2026-12-23-coordination-overhead']
const sharedPaths = [...inputs, ...directories]
for (const dir of directories) collect(dir)
inputs.sort()

function snapshot(revision, compare) {
  assert.match(revision, /^[0-9a-f]{40}$/)
  const hash = createHash('sha256').update(revision + '\0')
  for (const path of inputs) {
    assert.ok(lstatSync(root + path).isFile(), 'Expected a regular file at ' + path)
    const data = readFileSync(root + path)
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
  writeFileSync(record, JSON.stringify(snapshot(revision, tree), null, 2) + '\n')
} else {
  assert.equal(process.argv.length, 2, 'Expected no arguments or --pin')
}

const pin = JSON.parse(readFileSync(record, 'utf8'))
assert.deepEqual(snapshot(pin.revision), pin, 'V1 sources changed. Follow website/DOCUMENTATION.md before publishing.')
console.log('Verified ' + pin.files + ' V1 files at ' + pin.revision)
