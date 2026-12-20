// Node 24. This reads committed metadata only, including the captured semver verdicts.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { displayName } from '../2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'

type Package = {
  name: string, version: string, owners: string[], repository: string | null,
  terms: string | null, requires: string | null
}
type Npm = Package & {
  manager: 'npm', compatible: boolean | null, deprecated: string | null,
  deps: number, bytes: number, scripts: string[], integrity: boolean, attestation: boolean,
  downloads: number
}
type Release = Package & { observed: string, yanked: boolean }
type Python = Release & { manager: 'PyPI' }
type Crate = Release & { manager: 'Cargo', recentDownloads: number }
type Candidate = Npm | Python | Crate
type Owner = { id: string, name: string }
type Snapshot = {
  asOf: string, node: string, semver: string, window: {start: string, end: string},
  packages: Candidate[]
}

const path = (name: string) => join(import.meta.dirname, name)
const read = (name: string) => readFileSync(path(name), 'utf8')
const snapshot: Snapshot = JSON.parse(read('registry.json'))
const { node, semver, asOf, window: { start, end }, packages } = snapshot
const owners: Owner[] = JSON.parse(read('../2026-12-15-aiur-v1-component-review/inventory.json'))
owners.sort((a, b) => a.id.localeCompare(b.id))
const ids = new Map<string, Candidate[]>()
const guideText = new Map<string, string>()
const pad = (i: number) => String(i).padStart(2, '0')
const guides = (id: string) => {
  const first = Math.floor((Number(id.slice(3)) - 1) / 13) * 13 + 1
  return 'guide/' + pad(first) + '-' + pad(first + 12) + '.md'
}

const args = process.argv.slice(2)
assert(!args.length || (args.length === 1 && args[0] === '--write'), 'Expected no flag or --write')
assert.equal(owners.length, 78)
for (const [i, owner] of owners.entries()) {
  assert.equal(owner.id, 'BO-' + pad(i + 1))
  const guide = guides(owner.id)
  if (!guideText.has(guide)) guideText.set(guide, read(guide))
  assert(owner.name.trim() && guideText.get(guide)?.includes('## ' + owner.id + '\n'), owner.id)
  ids.set(owner.id, [])
}
const day = (s: string) => new Date(s).toISOString().slice(0, 10) === s
const count = (value: number) => Number.isSafeInteger(value) && value >= 0
const field = (value: string | null) => value === null ||
  (typeof value === 'string' && value.length > 0 && !/[\r\n`\[\]<>]/.test(value))
const version = /^\d+\.\d+\.\d+$/
assert(version.test(node) && version.test(semver))
assert(day(asOf) && day(start) && day(end) && start < end && end <= asOf)
assert.equal(Date.parse(end) - Date.parse(start), 6 * 86_400_000, 'Seven inclusive days')

const npm = packages.filter(p => p.manager === 'npm')
const python = packages.filter(p => p.manager === 'PyPI')
const cargo = packages.filter(p => p.manager === 'Cargo')
// A deliberate change in coverage needs an explicit review of the totals.
assert.deepEqual([npm.length, python.length, cargo.length], [111, 7, 5])
assert.deepEqual(packages, [...npm, ...python, ...cargo])
for (const group of [npm, python, cargo]) {
  assert.deepEqual(group.map(p => p.name), [...new Set(group.map(p => p.name))].sort())
}

for (const p of packages) {
  assert(/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(p.name), p.name)
  assert(/^\d[\w.+-]*$/.test(p.version), p.name)
  assert(p.repository === null || /^https:\/\/github\.com\/[\w.-]+\/[\w./-]+$/.test(p.repository), p.name)
  assert(field(p.terms) && (p.requires === null || /^[\d.|, x^~<>=*-]+$/.test(p.requires)), p.name)
  assert(p.owners.length, p.name)
  assert.deepEqual(p.owners, [...new Set(p.owners)].sort(), p.name)
  for (const id of p.owners) {
    const selected = ids.get(id)
    assert(selected, 'Unknown component ' + id)
    selected.push(p)
  }
  if (p.manager === 'npm') {
    assert(field(p.deprecated) && [p.downloads, p.bytes, p.deps].every(count), p.name)
    assert(typeof p.integrity === 'boolean' && typeof p.attestation === 'boolean', p.name)
    assert(p.requires === null ? p.compatible === null : typeof p.compatible === 'boolean', p.name)
    assert.deepEqual(p.scripts, ['preinstall', 'install', 'postinstall'].filter(k => p.scripts.includes(k)), p.name)
  } else {
    assert(day(p.observed) && p.observed <= asOf && typeof p.yanked === 'boolean', p.name)
    if (p.manager === 'Cargo') assert(count(p.recentDownloads), p.name)
  }
}
const associations = packages.reduce((n, p) => n + p.owners.length, 0)
const sampled = [...ids.values()].filter(list => list.length).length
assert.deepEqual([associations, sampled], [145, 64])

const code = (s: string) => '`' + s.replaceAll('|', '\\|') + '`'
const digits = (n: number) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
// npm's web route keeps the slash in a scoped name. Only the metadata API encodes it.
const npmPage = (p: Npm) => 'https://www.npmjs.com/package/' + p.name
const cratePage = (p: Crate) => 'https://crates.io/crates/' + p.name
const releasePage = (p: Candidate) => {
  if (p.manager === 'npm') return npmPage(p) + '/v/' + p.version
  if (p.manager === 'PyPI') return 'https://pypi.org/project/' + p.name + '/' + p.version + '/'
  return cratePage(p) + '/' + p.version
}
const ref = (p: Candidate) => '[' + p.name + ' ' + p.version + '](' + releasePage(p) + ')'
const volume = (p: Npm) => '[' + digits(p.downloads) + '](' + npmPage(p) + ')'
const recent = (p: Crate) => '[' + digits(p.recentDownloads) + '](' + cratePage(p) + ')'
const links = (p: Candidate) => p.owners.map(id => '[' + id + '](#' + id.toLowerCase() + ')').join(' ')
const terms = (p: Candidate) => (p.terms ? p.terms.replaceAll('|', '\\|') : '**Missing terms**') +
  (p.repository ? ' · [source](' + p.repository + ')' : ' · **missing repo**')
const engine = (p: Npm) => p.requires ? (p.compatible ? 'Yes ' : '**No** ') + code(p.requires) : 'Unspecified'
const flags = (p: Npm) => [
  p.deprecated && '**Deprecated** ' + p.deprecated.replaceAll('|', '\\|'),
  !p.integrity && '**Missing digest**',
  p.attestation ? 'Pointer' : 'No pointer',
  ...p.scripts.map(k => '**' + k + '**')
].filter(Boolean).join(' · ')
const release = (p: Python | Crate) => p.observed + (p.yanked ? ' · **yanked**' : '')
const table = (cells: string[]) => '| ' + cells.join(' | ') + ' |'
const listed = (items: Candidate[]) => items.map(p => code(p.name)).join(', ') || 'none'
const needsTerms = packages.filter(p => !p.terms || /^(SEE LICENSE|Review at source)/.test(p.terms))
const summary = (p: Candidate) => {
  const notes = []
  if (!p.repository) notes.push('missing repository')
  if (needsTerms.includes(p)) notes.push('review terms')
  if (p.manager === 'npm') {
    if (p.compatible === false) notes.push('excludes Node ' + node)
    if (p.deprecated) notes.push('deprecated')
    notes.push(...p.scripts)
  } else if (p.yanked) notes.push('yanked')
  return ref(p) + (notes.length ? ' **(' + notes.join(', ') + ')**' : '')
}
const google = npm.find(p => p.name === 'googleapis')
const example = google
  ? ' For [Artifact Bridge](#bo-63), ' + ref(google) + ' declares ' + google.deps + ' direct dependencies but occupies ' + digits(google.bytes) + ' bytes unpacked before dependencies.'
  : ''
const command = 'node docs/research/2026-12-17-reuse-options/registry.mts'

const lines = [
  '# Package evidence for Aiur V1', '',
  '**' + asOf + '** · ' + packages.length + ' packages across ' + sampled + ' components. [Find a component](#components) · [npm](#npm) · [PyPI](#pypi) · [Cargo](#cargo) · [Renew the evidence](#renew-the-evidence)', '',
  'Compare an adapter with the [direct approach](REPORT.md) for the same caller. A registry listing carries no approval to install, copy, ship or start a trial. No candidate was installed or run for this registry survey.', '',
  'Package names open the reviewed releases. Download counts open the current package pages, where the totals may have changed. Source links open the upstream repositories.', '',
  '## What changes a decision', '',
  '- **Host fit** · Node ' + node + ' satisfies ' + npm.filter(p => p.compatible).length + ' declared ranges. ' + npm.filter(p => !p.requires).length + ' packages omit the range. Packages excluding this runtime include ' + listed(npm.filter(p => p.compatible === false)) + '. Keep [Stream Deck](#bo-76) on its existing sidecar. Evaluate Companion only in a supported host.',
  '- **Native code** · Check the target OS, CPU, ABI, permissions and bundled executables for DuckDB, Codex and HID drivers. Confirm the selected binary works on a clean consumer machine without Cargo. Keep Python tools isolated from the Node entry point.',
  '- **Maintenance** · ' + npm.filter(p => p.deprecated).length + ' npm deprecation notices and ' + [...python, ...cargo].filter(p => p.yanked).length + ' yanked PyPI or Cargo releases in this sample. The npm manifests did not include publication dates. Check recent fixes, advisory history and open compatibility issues before selecting a version.',
  '- **Trust** · ' + npm.filter(p => p.integrity).length + ' npm records contain an integrity digest. ' + npm.filter(p => p.attestation).length + ' advertise an attestation pointer. We did not verify digests or attestations. Check publisher identity, the exact artifact and its provenance separately. Missing repository metadata for ' + listed(packages.filter(p => !p.repository)) + '.',
  '- **Install hooks** · Inspect ' + listed(npm.filter(p => p.scripts.length)) + ' before enabling scripts. The table shows declared preinstall, install and postinstall hooks on the selected package only. Transitive scripts and implicit native builds can still run.',
  '- **Terms** · Read the exact license files for ' + listed(needsTerms) + '. A label alone cannot establish reuse rights. Check attribution, redistribution, bundled assets and any separate provider or service terms.',
  '- **Runtime support** · The Codex CLI manifest identifies a distribution. Check the installed server for [quota](#bo-23), [model selection](#bo-24) and [history](#bo-51) support separately. MCP server and HTTP adapter versions advance independently. Check peer ranges. The optional Inspector has stricter Node requirements and an install hook.', '',
  '## npm', '',
  'Weekly downloads cover **' + start + ' through ' + end + '** inclusive across **all versions**. Automation, transitive installs and caches affect totals. They cannot establish quality, distinct users, maintenance or adoption of the linked version.', '',
  'The direct count covers keys in ' + code('dependencies') + '. The size comes from ' + code('dist.unpackedSize') + ' for the package alone.' + example + ' Measure the resolved tree, optional binaries, startup time and installed size separately.', '',
  '**Measured examples** · In the [Linux x64 installation study](probes/GRAPHS.md#local-installation-cost), [OpenAI Agents](#bo-01) 0.24.0 plus Zod occupied 75,872,568 bytes across 27 packages. Its manifest alone reports 23,685 unpacked bytes for the top-level package. [LangGraph](#bo-19) 1.8.1 with core, the Postgres saver and pg occupied 55,564,618 bytes across 38 packages, excluding the database.', '',
  'The optional [Build Order](#bo-40) comparison paired graphology-dag with Graphology. The study measured 3,336,070 bytes for the pair and its dependencies. The direct walk remains the default. Use the [historical versions](probes/graph-versions.json) for reproduction. A newer registry entry does not extend a previous result to that version.', '',
  '| Package and registry version | Component | Weekly downloads | Node ' + node + ' | Direct | Bytes | Terms and source | Attestation and hooks |',
  '| --- | --- | ---: | --- | ---: | ---: | --- | --- |',
  ...npm.map(p => table([ref(p), links(p), volume(p), engine(p), digits(p.deps), digits(p.bytes), terms(p), flags(p)])),
  '', '## PyPI', '',
  'The date belongs to the first listed file for the release. Python requirements come from project metadata. No comparable download series was collected.', '',
  '| Package and registry version | Component | File upload | Python | Terms and source |',
  '| --- | --- | --- | --- | --- |',
  ...python.map(p => table([ref(p), links(p), release(p), p.requires ? code(p.requires) : 'Unspecified', terms(p)])),
  '', '## Cargo', '',
  'The release date and declared Rust minimum refer to the linked version. Recent counts are the rolling crate-wide ' + code('recent_downloads') + ' at capture. The live counter changes. Keep these separate from the npm week.', '',
  '| Package and registry version | Component | Published | Rust minimum | Recent downloads | Terms and source |',
  '| --- | --- | --- | --- | ---: | --- |',
  ...cargo.map(p => table([ref(p), links(p), release(p), p.requires ?? 'Unspecified', recent(p), terms(p)])),
  '', '## Renew the evidence', '',
  'The following API paths reproduce the metadata lookup. The [saved observations](registry.json) preserve the figures at capture.', '',
  '- npm · ' + code('https://registry.npmjs.org/{encoded-package}/{version}') + '. Encode the slash in a scoped name as ' + code('%2F') + '. For the recorded download window use ' + code('https://api.npmjs.org/downloads/point/' + start + ':' + end + '/{package}') + '.',
  '- PyPI · ' + code('https://pypi.org/pypi/{package}/{version}/json') + '.',
  '- Cargo · ' + code('https://crates.io/api/v1/crates/{crate}/{version}') + '. Read the rolling count from ' + code('https://crates.io/api/v1/crates/{crate}') + '.', '',
  '1. To refresh candidates, read the npm ' + code('latest') + ' manifest, PyPI project JSON or crates.io ' + code('max_stable_version') + '. Match identities and versions. Record deprecations, yanks, terms and source changes in the snapshot. Source links normalize repository shorthands, issue and release URLs to HTTPS. A truncated license becomes “Review at source”.',
  '2. Query npm downloads for the same complete seven days and verify the returned name and date bounds. Use an existing node-semver installation to evaluate ' + code('semver.satisfies(node, requires)') + ' for valid declared ranges. This capture used semver ' + semver + '. Leave missing engines unknown. The offline check validates the saved fields without recalculating version compatibility.',
  '3. Update scope totals in [registry.mts](registry.mts) when selections change. From the root, run ' + code(command + ' --write') + ' to regenerate this page and ' + code(command) + ' to check it offline with Node 24.',
  '4. For an override, record the affected caller, alternative, version, reason, owner decision and revisit condition in the [component review](README.md#review-one-component). Preserve contrary evidence. A new release alone does not change the selected approach.', '',
  '## Components', '',
  'The component name opens its reuse analysis. Package links open the reviewed releases. ' + associations + ' associations include shared candidates. The ' + (owners.length - sampled) + ' unsampled components still have a review.', ''
]

for (const owner of owners) {
  const {id} = owner
  const list = ids.get(id)!
  const review = '**[' + displayName(owner) + '](' + guides(id) + '#' + id.toLowerCase() + ')**'
  lines.push('### ' + id, '', review + ' · ' + (list.map(summary).join(' · ') || 'No registry sample.'), '')
}

const output = lines.join('\n').trimEnd() + '\n'
assert.doesNotMatch(output, /\]\(https:\/\/(?:(?:api|registry)\.npmjs\.org|api\.github\.com|pypi\.org\/pypi|crates\.io\/api)\//,
  'Link to a package or repository page. Keep API endpoints in the reproduction notes.')
assert(output.split('\n').length - 1 <= 500, 'Keep the report within 500 lines')
if (process.argv.includes('--write')) writeFileSync(path('REGISTRY.md'), output)
else assert(read('REGISTRY.md') === output, 'Refresh REGISTRY.md with ' + command + ' --write')
console.log('Checked ' + packages.length + ' package records and ' + owners.length + ' component links offline.')
