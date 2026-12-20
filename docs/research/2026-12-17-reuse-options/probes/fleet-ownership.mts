// Research replay only. Run at the Aiur repository root with Node 24 and rustc.
// Expected outputs describe the V0 binary. Several would be inadequate for V1.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const source = 'src/lib/aiur/gateway/reconcile_policy.rs'
const dir = mkdtempSync(join(tmpdir(), 'aiur-fleet-'))
const binary = join(dir, 'view')
const input = join(dir, 'reports')
const encode = (s: string) => Buffer.from(s).toString('base64url')
const orders = ['012', '021', '102', '120', '201', '210']
const hosts = ['a', 'b', 'c']
type Fixture = [name: string, a: string, b: string, c: string, selected: string, owner: string]
// Each host supplies "generation/owner", "/" for no claim, or "generation/" for release.
// All rows are live and equally active. Host c supplies the most recent observation.
const cases: Fixture[] = [
  ['absent', '/', '/', '/', 'c', ''],
  ['release', '5/a', '6/', '/', 'c', ''],
  ['two owners', '5/a', '5/b', '/', 'c', ''],
  ['owner and release', '5/a', '5/', '/', 'c', ''],
  ['agreement', '5/b', '5/b', '/', 'b', 'b'],
  ['newer wins', '5/a', '5/b', '6/a', 'a', 'a'],
  ['remote owner', '5/d', '/', '/', 'c', 'd'],
  ['precise generations', '9007199254740993/a', '9007199254740992/b', '/', 'a', 'a'],
  ['outside u64', '18446744073709551616/a', '5/b', '/', 'b', 'b'],
]

try {
  console.log(execFileSync('rustc', ['--version'], { encoding: 'utf8' }).trim())
  execFileSync('rustc', ['--edition=2021', source, '-o', binary])
  for (const [name, a, b, c, selected, owner] of cases) {
    const rows = [a, b, c].map((claim, i) => {
      const [generation, id] = claim.split('/')
      return [encode('42'), encode(hosts[i]), '1', '1', 100 + i, generation, encode(id)].join('\t')
    })
    for (const order of orders) {
      writeFileSync(input, [...order].map(i => rows[Number(i)]).join('\n'), { mode: 0o600 })
      const actual = execFileSync(binary, [input], { encoding: 'utf8' })
      const rowIndex = order.indexOf(String(hosts.indexOf(selected)))
      assert.equal(actual, rowIndex + '\t' + encode(owner) + '\n', name + ' ' + order)
    }
    console.log(name, 'source', selected, 'owner', owner || '(blank)')
  }
  assert.equal(Number('9007199254740993'), Number('9007199254740992'))
  console.log(cases.length * orders.length, 'V0 outputs matched. Number merges adjacent generations.')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
