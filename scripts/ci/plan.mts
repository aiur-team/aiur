import { cratesFor, rustInput } from './crates.mts'
import { files } from '../../docs/formal/catalog.mts'
import { sources } from '../api-docs.mts'
import { affectedBy, componentCase, packageRoot } from './consumers.mts'
import { packagesFor, ownerRoot } from './packages.mts'
import { modelsFor } from './proofs.mts'
import { apiGenerator, design, wireInputs, wireModel } from './inputs.mts'
import type { Tree } from './revisions.mts'

const selectorTest = 'scripts/ci/plan.test.mts'
const generatorTest = 'scripts/api-docs.test.mts'
const repository = /^checks\/[^/]+\.test\.mjs$/
const component = /^components\/[a-z][a-z0-9-]*\//
const testLike = /\.(?:test|spec)\.[cm]?[jt]sx?$/
const typed = /^(?:components|docs\/formal|scripts\/(?:ci|api-docs|packages))\/.*\.m?ts$|^scripts\/[^/]+\.mts$/
const script = /\.(?:sh|bash)$/
const sorted = (values: Iterable<string>) => [...new Set(values)].sort()

function broadReason(path: string) {
  if (['.github/workflows/v1.yml','scripts/test-components.mts'].includes(path)
    || /^(?:\.github\/ci|scripts\/ci)\//.test(path)) return 'shared CI input ' + path
  if (wireInputs.has(path) || rustInput.test(path) || /^components\/.+\/(?:LICENSE|NOTICE)$/.test(path)) return
  if (component.test(path)) {
    if (!/\.(?:m?[jt]s|bash|sh|md|json|css)$/.test(path)) return 'unknown component input ' + path
    return
  }
  if (apiGenerator(path) || path === generatorTest) return
  if (/^(?:docs\/|\.agents\/skills\/|scripts\/packages\/|scripts\/review-pr\.mjs|\.gitignore$|\.github\/CODEOWNERS$)/.test(path)) return
  if (/^(?:[A-Z][A-Z0-9]*(?:\.md)?|checks\/(?:[^/]+\.test|run-formal|verify-models)\.mjs)$/.test(path)) return
  return 'unclassified input ' + path
}

function checksFor(diff: string[], head: Tree, all: string[]) {
  const keep = new Set<string>()
  const add = (...names: string[]) => names.forEach(name => keep.add('checks/' + name + '.test.mjs'))
  for (const path of diff) {
    if (repository.test(path)) keep.add(path)
    // Donate's cases run in two processes. Select both or neither.
    if (/^checks\/donate(?:-pickup)?\.test\.mjs$/.test(path)) add('donate','donate-pickup')
    if (path === 'scripts/packages/consumer-types.mts') add('package-types')
    if (/^scripts\/packages\/(?:installs|isolated|pack|check)\.mts$/.test(path)) add('packages-parallel')
    if (/^(?:components|checks|scripts|docs\/formal)\//.test(path)) add('source')
    if (path.endsWith('.md') || !head.has(path)) add('links')
    if (/^\.agents\/skills\/|\/SKILL\.md$/.test(path)) add('evidence', 'skills','runtime-plan','source','verification')
    if (path === 'V1.md') add('plan')
    if (['LICENSE','NOTICE'].includes(path)) add('branch')
    if (['README.md','components/donate/PR.md'].includes(path)) add('evidence')
    if (/^(?:AGENTS|CLAUDE|CONTRIBUTING|CONTRIBUTORS|V1|TESTING|SECURITY)\.md$/.test(path)
      || path === 'scripts/review-pr.mjs' || path === '.github/CODEOWNERS') add('branch','evidence','review-pr','outside-work','source')
    if (path.startsWith('docs/formal/') || /^(?:components\/verify\/tools\/.*\.mts|checks\/.*formal\.mjs|checks\/verify-models\.mjs)$/.test(path)) add('formal')
    if (/^components\/donate\/(?:plan|notice)\.mjs$|^components\/donate\/project\.json$/.test(path)) add('offers')
    if (/^docs\/(?:v1\.mts|research\/|spec\/)/.test(path)) {
      // Several design checks reconstruct one graph from all the reviewed sources.
      for (const file of all) if (!/^checks\/(?:component-run|review-pr|outside-work|donate|donate-pickup)\./.test(file)) keep.add(file)
    }
  }
  return keep
}

function selectConsumers(before: Tree, head: Tree, changed: string[], reasons: string[]) {
  const prior = affectedBy(before)
  const current = before === head ? prior : affectedBy(head)
  const impact = new Set([...prior(changed), ...current(changed)])
  const addedCases = new Set(changed.filter(file => componentCase.test(file) && !before.has(file) && head.has(file)))
  for (const path of changed) {
    if (!component.test(path)) continue
    if (path.endsWith('/package.json') || rustInput.test(path)) continue
    const root = ownerRoot(head, path) ?? ownerRoot(before, path) ?? packageRoot(path)
    if (componentCase.test(path) && !head.has(path)) {
      const sameOwner = (file: string) => componentCase.test(file) && (ownerRoot(head, file) ?? packageRoot(file)) === root
      const moved = [...addedCases].find(file => sameOwner(file) && head.get(file)?.oid === before.get(path)?.oid)
      if (moved) addedCases.delete(moved)
      else {
        reasons.push('check remaining cases after removing ' + path)
        for (const file of head.keys()) if (sameOwner(file)) impact.add(file)
      }
      continue
    }
    if (testLike.test(path) || path.endsWith('.md')) continue
    if ([...prior([path]), ...current([path])]
      .some(p => componentCase.test(p) && head.has(p))) continue
    reasons.push('inspect owner of ' + path)
    for (const file of head.keys()) if (file.startsWith(root)) impact.add(file)
  }
  return impact
}

/** Resolve one tested tree. A narrow run never masquerades as a measurement of the whole suite. */
export function plan(before: Tree | undefined, head: Tree, changes?: string[]) {
  const paths = [...head.keys()]
  const allChecks = paths.filter(path => repository.test(path))
  const diff = sorted(changes ?? [])
  let removal: string | undefined
  for (const removed of diff.filter(path => before?.has(path) && !head.has(path))) {
    if (repository.test(removed)) removal = 'removed repository test ' + removed
    if (!componentCase.test(removed)) continue
    const root = ownerRoot(before!, removed) ?? packageRoot(removed)
    if (!paths.some(file => componentCase.test(file) && (ownerRoot(head, file) ?? packageRoot(file)) === root))
      throw Error('Review removal of the last test under ' + root)
  }
  const audit = !before || !changes
  const generatorChanged = diff.some(apiGenerator)
  const apiIndex = audit || generatorChanged || diff.includes('docs/api.json')
  const shared = diff.filter(path => path !== selectorTest || !before?.has(path) || !head.has(path))
  const full = audit ? 'audit or unavailable base' : removal ?? shared.map(broadReason).find(Boolean)
  const reasons = full ? [full] : ['changed files, their callers and declared inputs']
  const impact = full ? new Set(paths) : selectConsumers(before!, head, diff, reasons)
  const repo = full ? new Set(allChecks) : checksFor(diff, head, allChecks)
  const production = new Set([...impact].filter(path => {
    if (path.startsWith('docs/formal/') || path.startsWith(design)) return true
    return !testLike.test(path) && !/\.(?:md|css)$/.test(path)
  }))
  // A deleted crate has no new owner. Verify the remaining manifests against the new tree.
  const retired = diff.some(path => rustInput.test(path) && path.endsWith('/Cargo.toml') && before?.has(path) && !head.has(path))
  const sharedLicense = diff.includes('LICENSE') || diff.includes('NOTICE')
  const crates = cratesFor(head, retired || sharedLicense ? paths : [...diff, ...impact])
  for (const crate of crates) production.add(crate)
  const wire = !!full || diff.some(path => wireInputs.has(path))
  if (wire) production.add(wireModel)
  const models = full ? sorted(files.keys()) : modelsFor(head, production)
  if (models.length) repo.add('checks/formal.test.mjs')
  const runs = new Set([...impact].filter(file => head.has(file)))
  for (const id of models) {
    const root = 'docs/formal/' + files.get(id)
    for (const path of paths) if (path === root || path.startsWith(root.slice(0,-4) + '/')) runs.add(path)
  }
  for (const path of diff) {
    if (head.has(path) !== before?.has(path) && /^(?:components|scripts|checks|\.agents)\//.test(path))
      repo.add('checks/runtime-plan.test.mjs')
  }
  const tests = sorted([...runs].filter(file => componentCase.test(file) &&
    !(repo.has('checks/donate.test.mjs') && file.endsWith('.mjs'))))
  if (generatorChanged || diff.some(path => /^scripts\/packages\/.*\.mts$/.test(path)))
    for (const path of paths) if (path.startsWith('scripts/') && path.endsWith('.mts')) runs.add(path)
  const types = sorted([...runs].filter(path => typed.test(path)))
  const bash = sorted([...runs].filter(path => script.test(path)))
  const apiTools = !!full || generatorChanged
  const api = sources(process.cwd()).filter(path => apiTools || runs.has(path))
  const { packages, unpacked } = packagesFor(head, impact, api, !!full, before)
  if (!full && !packages.length && !tests.length && !types.length && !models.length && !repo.size && !bash.length && !api.length && !apiTools && !apiIndex) {
    repo.add('checks/links.test.mjs')
    reasons.push(diff.length ? 'no executable owner for these inputs' : 'identical trees')
  }
  if (apiTools || apiIndex || diff.includes(generatorTest)) repo.add(generatorTest)
  repo.add(selectorTest)
  return { full, reasons, checks: sorted(repo), types, tests, models, api, apiTools, apiIndex, bash, crates, wire, packages, unpacked }
}
