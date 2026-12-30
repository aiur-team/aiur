// Maintainer command only. Run from a clean, reviewed V1 checkout, never from an incoming PR.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import ts from 'typescript'
import { comparedCases } from './compared-cases.ts'
import claims from '../components/verified/claims.json' with { type: 'json' }
import fixtures from '../components/verified/code.json' with { type: 'json' }

const file = new URL('../components/verified/run.json', import.meta.url)
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const node = (...args) => execFileSync(process.execPath, args, {
  encoding: 'utf8', env: { TMPDIR: process.env.TMPDIR }, timeout: 240_000
})
const [revision, flag, ...rest] = process.argv.slice(2)
assert.ok(!rest.length && (!flag || flag === '--write'), 'Expected a reviewed commit and optional --write')
assert.match(revision, /^[\da-f]{40}$/)
assert.equal(fixtures.revision, revision, 'Review code cases and their source lines first')

function checkout() {
  assert.equal(git('rev-parse', 'HEAD'), revision)
  git('merge-base', '--is-ancestor', revision, 'refs/remotes/origin/v1')
  assert.equal(git('status', '--porcelain', '--ignored'), '', 'Expected a clean V1 tree')
}

// Only copy the reviewed public rules. Never import the model into the website.
function literal(node) {
  if (ts.isStringLiteral(node)) return node.text
  assert.ok(ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
  return literal(node.left) + literal(node.right)
}
function rules(path) {
  const src = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest)
  assert.equal(src.parseDiagnostics.length, 0, path)
  const declarations = src.statements.filter(ts.isVariableStatement).flatMap(s => s.declarationList.declarations)
  const value = declarations.find(d => d.name.getText(src) === 'contract')?.initializer
  const contract = value && ts.isAsExpression(value) ? value.expression : value
  assert.ok(contract && ts.isObjectLiteralExpression(contract), path)
  const property = contract.properties.find(p => p.name?.getText(src) === 'invariants')
  assert.ok(property && ts.isPropertyAssignment(property) && ts.isArrayLiteralExpression(property.initializer), path)
  const line = src.getLineAndCharacterOfPosition(property.getStart(src)).line + 1
  return { line, rules: property.initializer.elements.map(literal) }
}

function models() {
  const ids = node('components/verify/tools/check.mts', '--list').trim().split('\n')
  assert.deepEqual(ids, Object.keys(claims).sort(), 'Review the full model inventory')
  const rows = {}
  // Bound the work per invocation of the existing isolated checker.
  for (let i = 0; i < ids.length; i += 12) {
    const selected = ids.slice(i, i + 12)
    const output = node('checks/verify-models.mjs', ...selected)
    const records = [...output.matchAll(/^model (docs\/formal\/(?:flows\/)?([\w-]+)\.mts) ([a-f0-9]{64}) (\d+) passed$/gm)]
    assert.deepEqual(records.map(r => r[2]).sort(), selected)
    for (const [, path, id, sha256, count] of records) {
      assert.ok(Number(count) > 0)
      rows[id] = { passed: Number(count), sha256, ...rules(path) }
    }
    console.error('Read', Object.keys(rows).length, 'models')
  }
  return Object.fromEntries(Object.keys(claims).map(id => [id, rows[id]]))
}

function compareCode() {
  const files = new Set(), names = [], counts = {}
  for (const { id, source, line, cases } of fixtures.comparisons) {
    assert.match(source, /^[a-z0-9-]+\/(src|test)\/[a-z0-9-]+\.test\.m?ts$/)
    const path = 'components/' + source
    files.add(path)
    const lines = readFileSync(path, 'utf8').split('\n')
    const name = lines[line - 1]?.match(/^test\('([^']+)',/)?.[1]
    assert.ok(name && !names.includes(name), path + '#' + line)
    const checked = comparedCases(lines, line)
    assert.equal(checked, cases, name)
    counts[source + '#' + line] = { id, cases: checked }
    names.push(name)
  }
  assert.ok(names.length)
  const pattern = '^(?:' + names.map(name => RegExp.escape(name)).join('|') + ')$'
  const tap = node('--test', '--test-isolation=none', '--test-reporter=tap', '--test-name-pattern=' + pattern, ...files)
  assert.deepEqual([...tap.matchAll(/^ok \d+ - (.+)$/gm)].map(m => m[1]).sort(), names.sort())
  assert.doesNotMatch(tap, /^# (?:fail|cancelled|skipped|todo) [1-9]/m)
  console.error('Compared', names.length, 'fixtures')
  return counts
}

checkout()
const counts = compareCode()
const results = models()
checkout()
const run = { revision, checked: new Date().toISOString().slice(0, 10), node: process.version, counts, results }
if (flag === '--write') {
  const rows = Object.entries(run.results).map(([id, result]) => '    "' + id + '": ' + JSON.stringify(result))
  const header = JSON.stringify({ ...run, results: {} }, null, 2)
  const output = header.replace('"results": {}', () => '"results": {\n' + rows.join(',\n') + '\n  }')
  assert.deepEqual(JSON.parse(output), run)
  writeFileSync(file, output + '\n')
} else {
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  assert.deepEqual({ ...run, checked: saved.checked }, saved)
}
