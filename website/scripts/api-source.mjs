import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

// Independently check the reviewed Git tree. Never import code from the release being pinned.
function publicInputs(tree) {
  const files = new Map()
  for (const entry of tree.split('\0')) {
    const [meta, path] = entry.split('\t')
    if (!path || !/\.(?:[cm]?[tj]s|[tj]sx)$/.test(path)) continue
    if (/\/(?:test|tests|__tests__|examples|fixtures|demos|tools|node_modules|dist|target)\//.test(path)) continue
    if (/^test[-_]|(?:^|[._-])(?:tests?|spec)\.[^.]+$|\.d\.[^.]+$/.test(path.split('/').at(-1))) continue
    assert.match(meta, /^100644 blob [a-f0-9]{40}$/, 'Expected a regular API source at ' + path)
    files.set(path, meta.split(' ')[2])
  }
  return files
}

function validateEntry(entry) {
  assert.ok(typeof entry.name === 'string' && entry.name.length)
  assert.ok(typeof entry.summary === 'string' && entry.summary.trim())
  assert.ok(typeof entry.signature === 'string' && entry.signature.length)
  assert.ok(Number.isSafeInteger(entry.line) && entry.line > 0)
  assert.ok(['class', 'constant', 'function', 'interface', 'type'].includes(entry.kind))
  if (entry.returns !== undefined) assert.equal(typeof entry.returns, 'string')
  if (entry.throws !== undefined) {
    assert.ok(Array.isArray(entry.throws) && entry.throws.length)
    assert.ok(entry.throws.every(reason => typeof reason === 'string' && reason.trim()))
  }
  if (entry.parameters !== undefined) {
    assert.ok(Array.isArray(entry.parameters))
    for (const pair of entry.parameters) {
      assert.ok(Array.isArray(pair) && pair.length === 2 && pair.every(item => typeof item === 'string'))
    }
  }
}

/** Check the declaration metadata and source fingerprint without loading any component or project config. */
export function checkApiSource(tree, api, compiler) {
  const files = publicInputs(tree)
  const hash = createHash('sha256')
  for (const path of [...files.keys()].sort()) hash.update(path + '\0' + files.get(path) + '\0')
  assert.equal(api.input, hash.digest('hex'), 'API inputs changed. Regenerate docs/api.json on V1 before publishing.')
  assert.equal(api.format, 1)
  assert.equal(api.compiler, compiler, 'Use the same TypeScript version as the reviewed website lock.')
  assert.ok(Array.isArray(api.files) && api.files.length, 'Expected public API entries')
  for (const file of api.files) {
    assert.match(file.path, /^components\/[a-z][a-z0-9-]*\/(?:[\w.-]+\/)*[\w.-]+$/)
    assert.ok(files.delete(file.path), 'Unknown or duplicate API source ' + file.path)
    assert.ok(Array.isArray(file.entries) && file.entries.length)
    file.entries.forEach(validateEntry)
  }
}
