import assert from 'node:assert/strict'
import { isBuiltin } from 'node:module'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { ts } from '../api-docs/inspect.mts'
import type { Owner } from './index.mts'

export function options(node = true): import('typescript').CompilerOptions {
  const compiler = process.env.AIUR_TYPESCRIPT
  assert(compiler && isAbsolute(compiler), 'Use the pinned compiler as described in TESTING.md')
  return {
    strict: true, noEmitOnError: true, target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.NodeNext,
    types: node ? ['node'] : [], typeRoots: [join(dirname(compiler), '../../@types')],
    erasableSyntaxOnly: true, rewriteRelativeImportExtensions: true,
  }
}

export function check(program: import('typescript').Program) {
  const errors = ts.getPreEmitDiagnostics(program)
  if (errors.length) throw Error(ts.formatDiagnostics(errors.slice(0, 12), {
    getCanonicalFileName: file => file, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n',
  }))
}

function specifier(owner: Owner, source: string, reference: string, origins: Map<string,Owner>) {
  if (isBuiltin(reference)) return reference
  assert(reference.startsWith('.'), 'Expected a reviewed relative import: ' + reference)
  const target = resolve(dirname(source), reference).replace(/\.js$/, '.ts')
  const other = origins.get(target)
  assert(other, 'No package owns ' + target)
  const name = basename(target, '.ts') + '.js'
  if (other === owner) return './' + name
  const { manifest: pkg } = other
  const version = owner.manifest.dependencies?.[pkg.name] ?? owner.manifest.peerDependencies?.[pkg.name]
  assert.equal(version, pkg.version, 'Undeclared dependency ' + pkg.name)
  const entry = Object.keys(pkg.exports).find(key => {
    const route = pkg.exports[key]
    return typeof route !== 'string' && route.import === './dist/' + name
  })
  assert(entry, 'Private dependency ' + reference)
  return pkg.name + entry.slice(1)
}

/** Check original imports too. A private type alias can disappear from both emitted files. */
export function checkSourceReferences(source: import('typescript').SourceFile, origins: Map<string,Owner>) {
  const owner = origins.get(source.fileName)
  if (!owner) return
  const check = (value: string) => specifier(owner, source.fileName, value, origins)
  for (const ref of source.referencedFiles) check(ref.fileName)
  function visit(node: import('typescript').Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const path = node.moduleSpecifier
      if (path && ts.isStringLiteralLike(path)) check(path.text)
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      const path = node.argument.literal
      if (ts.isStringLiteralLike(path)) check(path.text)
    } else if (ts.isExternalModuleReference(node) && ts.isStringLiteralLike(node.expression)) {
      check(node.expression.text)
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const path = node.arguments[0]
      if (path && ts.isStringLiteralLike(path)) check(path.text)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(source, visit)
}

// TypeScript rewrites runtime extensions, but its declarations may retain .ts and checkout paths.
function link(code: string, owner: Owner, source: string, origins: Map<string,Owner>) {
  for (const { pos, end, fileName } of ts.preProcessFile(code).importedFiles.reverse()) {
    assert.equal(code.slice(pos + 1, end + 1), fileName, 'Unrecognized module spelling in ' + source)
    code = code.slice(0, pos + 1) + specifier(owner, source, fileName, origins) + code.slice(end + 1)
  }
  return code
}

/** Compile the selected entries once. Never copy adjacent tests, tools or dependency sources. */
export function compile(owners: Map<string,Owner>, selected: Owner[]) {
  const origins = new Map<string,Owner>()
  for (const owner of owners.values()) for (const input of owner.inputs.values()) {
    assert(!origins.has(input), 'Ambiguous package boundary: ' + input)
    origins.set(input, owner)
  }
  const files = selected.flatMap(item => [...item.inputs.values()].filter(path => path.endsWith('.ts')))
  const program = ts.createProgram(files, { ...options(), declaration: true })
  check(program)
  for (const source of program.getSourceFiles()) checkSourceReferences(source, origins)
  const output = new Map<string,string>()
  const result = program.emit(undefined, (name, text, _bom, _error, files) => {
    const input = files?.[0]?.fileName
    assert(input && files.length === 1)
    const owner = origins.get(input)
    assert(owner, 'Unregistered package source ' + input)
    if (!selected.includes(owner)) return
    const key = owner.slug + '/dist/' + basename(name)
    assert(!output.has(key), 'Conflicting package output ' + key)
    output.set(key, link(text, owner, input, origins))
  })
  assert(!result.emitSkipped && !result.diagnostics.length)
  return output
}
