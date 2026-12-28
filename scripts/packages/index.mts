import assert from 'node:assert/strict'
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { ts } from '../api-docs/inspect.mts'
import { sources } from '../api-docs.mts'
import { consumerInstalls, consumerTypes, type Platform } from './consumer-types.mts'

/** Named installed cases and the environments in which they must execute. */
export const scenarios = {
  reader: ['page', 'missing'], evaluator: ['evidence', 'page'], damaged: ['broken', 'page'],
  runner: ['runner'], handoff: ['accounting', 'claims', 'decision', 'landing', 'placement', 'progress', 'replay', 'resume', 'setup', 'workspace'],
} as const

const named = new Set<string>(Object.values(scenarios).flat())
const legacy = new Set<string>(scenarios.handoff)

/** Resolve an exact case filename. A special installation cannot silently become a standalone handoff. */
export function handoffName(file: string) {
  const name = file.slice(0, -'.test.mjs'.length)
  if (file.endsWith('.test.mjs') && named.has(name)) return legacy.has(name) ? name : undefined
  const match = /^([a-z][a-z0-9-]*)\.handoff\.test\.mjs$/.exec(file)
  if (!match || named.has(match[1]) || Object.hasOwn(scenarios, match[1])) throw Error('Register the installed case ' + file)
  return name
}

function staticImports(file: string, code: string) {
  const entries = new Set<string>()
  function visit(node: import('typescript').Node) {
    if (ts.isImportDeclaration(node)) {
      const ref = node.moduleSpecifier
      assert(ts.isStringLiteral(ref), 'Use static imports in handoff ' + file)
      if (ref.text.startsWith('node:')) return
      assert.match(ref.text, /^@aiur\/[a-z][a-z0-9-]*\/[\w-]+$/, 'Use public entries in handoff ' + file)
      entries.add(ref.text)
      return
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) throw Error('Import entries directly in handoff ' + file)
    if (ts.isCallExpression(node)) {
      const target = node.expression
      if (target.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(target) && target.text === 'require'))
        throw Error('Use static imports in handoff ' + file)
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest))
  assert(new Set([...entries].map(id => id.split('/')[1])).size >= 2, 'Import two installed owners in ' + file)
  return [...entries]
}

/** Inspect an installed caller without loading it in the source checkout. */
export function caseImports(file: string, code: string) {
  if (file.endsWith('.handoff.test.mjs')) return staticImports(file, code)
  const imports = ts.preProcessFile(code).importedFiles.map(i => i.fileName).filter(id => id.startsWith('@aiur/'))
  assert(imports.length, 'Declare an installed entry in ' + file)
  return imports
}

/** A consumer may use several entries of the same package. Install that owner only once. */
export function casePackages(file: string, code: string) {
  return [...new Set(caseImports(file, code).map(id => id.split('/')[1]))]
}

/** Require actual execution even if the caller was registered under an unused scenario. */
export function requireCase(file: string, code: string, slugs: Set<string>, exercised: Set<string>, all: boolean) {
  const packages = casePackages(file, code)
  if (all || packages.every(slug => slugs.has(slug)))
    assert(exercised.has(file), 'Installed case did not run: ' + file)
}

export type Manifest = {
  name: string, version: string, private: boolean, files: string[],
  aiurTypes?: Record<string, Platform>,
  aiurPeers?: Record<string, string[]>,
  exports: Record<string, string | { types: string, import: string }>,
  dependencies?: Record<string, string>,
  peerDependencies?: Record<string, string>,
  peerDependenciesMeta?: Record<string, { optional: boolean }>,
}
export type Owner = { slug: string, dir: string, manifest: Manifest, inputs: Map<string,string> }
export const root = resolve(import.meta.dirname, '../..')
export const components = join(root, 'components')

function readOwner(dir: string, code: string[]): Owner {
  const slug = basename(dir)
  assert.match(slug, /^[a-z][a-z0-9-]*$/)
  const raw = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  assert(raw.private === true && raw.type === 'module' && raw.license === 'Apache-2.0', slug)
  const keys = ['name','version','private','license','type','engines','files','exports','aiurTypes','aiurPeers','dependencies','peerDependencies','peerDependenciesMeta']
  assert(Object.keys(raw).every(key => keys.includes(key)), 'Unsupported manifest field in ' + slug)
  assert.deepEqual(Object.keys(raw.peerDependenciesMeta ?? {}).sort(), Object.keys(raw.peerDependencies ?? {}).sort())
  if (raw.engines || raw.peerDependencies?.['@types/node']) {
    assert.deepEqual(raw.engines, { node: '>=24.2.0' })
    assert.equal(raw.peerDependencies?.['@types/node'], '^24.0.0')
    assert.deepEqual(raw.peerDependenciesMeta['@types/node'], { optional: true })
  }
  const manifest: Manifest = raw
  assert.equal(manifest.name, '@aiur/' + slug)
  assert.equal(manifest.version, '0.0.0-local')
  assert.equal(new Set(manifest.files).size, manifest.files.length)
  assert.ok(manifest.files.includes('NOTICE'))
  const inputs = new Map<string,string>()
  for (const path of code) {
    const name = basename(path)
    if (!manifest.files.includes('dist/' + basename(path, '.ts') + '.js')) continue
    assert.match(name, /^[\w-]+\.ts$/)
    assert(!inputs.has(name), 'Ambiguous local source ' + name)
    inputs.set(name, path)
  }
  for (const file of manifest.files) {
    if (file === 'NOTICE') continue
    assert.match(file, /^dist\/[\w-]+\.(?:js|d\.ts|css)$/)
    const name = file.slice(5)
    if (name.endsWith('.css')) {
      const choices = ['src', 'styles'].map(folder => join(dir, folder, name)).filter(existsSync)
      assert.equal(choices.length, 1, 'Expected exactly one stylesheet for ' + slug + '/' + file)
      inputs.set(name, choices[0])
    } else assert(inputs.has(name.replace(/\.(js|d\.ts)$/, '.ts')), 'No source for ' + slug + '/' + file)
  }
  for (const [key, entry] of Object.entries(manifest.exports)) {
    assert.match(key, /^\.\/[\w-]+(?:\.css)?$/)
    if (typeof entry === 'string') {
      assert(key.endsWith('.css') && entry === './dist/' + key.slice(2), 'Only styles can omit declarations')
    } else {
      assert.deepEqual(Object.keys(entry), ['types', 'import'])
      assert(!key.endsWith('.css') && entry.import.endsWith('.js'))
      assert.equal(entry.types, entry.import.replace(/\.js$/, '.d.ts'), 'Mismatched types for ' + key)
    }
    const targets = typeof entry === 'string' ? [entry] : [entry.types, entry.import]
    for (const target of targets) {
      assert(target.startsWith('./dist/') && manifest.files.includes(target.slice(2)), 'Undelivered export ' + target)
    }
  }
  consumerTypes(manifest)
  consumerInstalls(manifest)
  assert(inputs.size && Object.keys(manifest.exports).length, 'Empty package ' + slug)
  for (const path of inputs.values()) {
    assert.ok(lstatSync(path).isFile() && path === realpathSync(path))
  }
  return { slug, dir, manifest, inputs }
}

/** Type support comes from the consumer's compiler. Resolve only local library peers here. */
export function localPeers(manifest: Manifest) {
  return Object.fromEntries(Object.entries(manifest.peerDependencies ?? {}).filter(([id]) => id !== '@types/node'))
}

/** Only an explicit package manifest establishes a distributable owner. */
export function inventory(args: string[]) {
  const dirs = new Map<string,string>()
  const owners = new Map<string,Owner>()
  const code = sources(root).filter(path => path.endsWith('.ts')).map(path => join(root, path))
  for (const file of readdirSync(components, { recursive: true }) as string[]) {
    if (basename(file) !== 'package.json' || file.split(/[\\/]/).some(part => part === 'node_modules')) continue
    const dir = resolve(components, file, '..')
    const slug = basename(dir)
    assert(!dirs.has(slug), 'Duplicate package ' + slug)
    dirs.set(slug, dir)
  }
  const all = args.length === 1 && args[0] === '--all'
  const names = new Set(all ? dirs.keys() : args)
  assert(names.size && !names.has('--all') && (all || names.size === args.length), 'Specify distinct package slugs or --all')
  for (const slug of names) {
    const dir = dirs.get(slug)
    assert(dir, 'Unknown local package ' + slug)
    assert(realpathSync(dir) === dir && lstatSync(join(dir, 'package.json')).isFile())
    const owner = readOwner(dir, code.filter(path => !relative(dir, path).startsWith('..')))
    owners.set(slug, owner)
    for (const id of Object.keys({ ...owner.manifest.dependencies, ...localPeers(owner.manifest) })) names.add(id.slice('@aiur/'.length))
  }
  for (const { manifest: pkg } of owners.values()) {
    for (const [name,version] of Object.entries({ ...pkg.dependencies, ...localPeers(pkg) })) {
      const target = owners.get(name.slice('@aiur/'.length))?.manifest
      assert(target && name === target.name && version === target.version, 'Unknown dependency ' + name)
      if (pkg.peerDependencies?.[name]) assert(pkg.peerDependenciesMeta?.[name]?.optional === true && !pkg.dependencies?.[name])
    }
  }
  return owners
}

/** Resolve the local build set. Peers are included only to exercise their consuming entries. */
export function select(owners: Map<string,Owner>, args: string[], withPeers = false) {
  const names = new Set(args.length === 1 && args[0] === '--all' ? owners.keys() : args)
  const result: Owner[] = []
  for (const name of names) {
    const owner = owners.get(name)
    assert(owner, 'Unknown local package ' + name)
    result.push(owner)
    const deps = { ...owner.manifest.dependencies, ...withPeers && localPeers(owner.manifest) }
    for (const peer of Object.keys(deps)) names.add(peer.slice('@aiur/'.length))
  }
  return result
}
