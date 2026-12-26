import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'

const root = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const read = path => readFileSync(path, 'utf8')
const options = 'docs/research/2026-12-17-reuse-options/'
const plan = JSON.parse(read(options+'languages.json'))

test('V1 components and contributor tools keep the three-language implementation policy', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--', 'components', 'scripts', 'checks', '.agents/skills'], { encoding: 'utf8' })
  assert.deepEqual(files.split('\0').filter(path => /\.(py|pyw|pyz)$/i.test(path)), [])
  const guide = read('.agents/skills/aiur-typescript/SKILL.md')
  assert.match(guide, /--strict --target es2024 --types node/)
})

test('V1 plans reuse V0 examples without their executable prerequisites', () => {
  for (const id of ['BO-02', 'BO-12', 'BO-61']) {
    assert.equal(plan.find(row => row.id === id).primary, 'TypeScript')
    const spec = read(root+'components/'+id+'.md')
    assert.match(spec.split('## Existing work')[0], /TypeScript/)
  }
  for (const row of plan) {
    assert.doesNotMatch([row.why, row.deps, row.test].join(' '), /\bpython\d*\b|\.py\b/i, row.id)
  }
  for (const issue of [9068, 9108, 9289, 9290, 9291]) {
    const brief = execFileSync(process.execPath, ['docs/v1.mts', String(issue)], { encoding: 'utf8' })
    assert.match(brief, /TypeScript/)
    const active = brief.split('\n').filter(line => !(line.startsWith('Prior evidence · https://github.com/') && line.endsWith('(historical)')))
    assert.doesNotMatch(active.join('\n'), /\bpython\d*\b|experiment_stats_cmd\.py|analytics\/experiment-stats|existing gh-access executable/i)
  }
})

test('active experiments, prerequisites and estimates agree on the runtime', () => {
  const legacy = /\bpython\d*\b|\.py\b|analytics\/experiment-stats/i
  assert.doesNotMatch(read(root+'integration/INDEPENDENT.md'), legacy)
  for (const name of readdirSync(options+'records').filter(x => x.endsWith('.json'))) {
    for (const row of JSON.parse(read(options+'records/'+name))) {
      assert.doesNotMatch([row.inHouse,row.prototype,row.review.start].join(' '), legacy, row.id)
    }
  }
  for (const row of plan) {
    const spec = read(root+'components/'+row.id+'.md')
    const [before, archive] = spec.split('## Existing work')
    if (legacy.test(archive?.split('## Prior art')[0])) assert.match(archive, /V0 evidence only/, row.id)
    assert.doesNotMatch(before, legacy, row.id)
    assert.doesNotMatch(spec.split('## Risks').at(-1), legacy, row.id)
  }
})

test('only active scope and examples change in the language amendment', async () => {
  const { linked, beforeLanguages } = await import('../'+root+'tools/receipt.mts')
  const changed = []
  for (const [i, row] of linked.entries()) {
    const prior = beforeLanguages[i]
    if (row.body === prior.body) continue
    changed.push(row.number)
    if (row.number === 9290) assert.match(row.body, /Export analyzeFrozen from design\.ts/)
    assert.deepEqual(row, { ...prior, body: row.body })
    assert.match(row.body, /TypeScript/)
    assert.doesNotMatch(row.body, /\bpython\d*\b|analytics\/experiment-stats|existing gh-access executable/i)
  }
  assert.deepEqual(changed.sort((a,b)=>a-b), [9068, 9289, 9290, 9291])
})
