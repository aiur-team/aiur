import { posix } from 'node:path'
import { ts } from '../api-docs/inspect.mts'
import type { Tree } from './revisions.mts'
import { addManifestReads } from './packages.mts'
import { addFileReads, reuseImports } from './inputs.mts'

export const componentCase = /^components\/(?:.+\.test\.m?[jt]s|.+\/test\/.+\.spec\.m?ts)$/
export const componentSource = /^components\/.+\.[cm]?[jt]sx?$/
export const packageRoot = (path: string) => path.split('/').slice(0, 2).join('/') + '/'
type Edge = (input: string, consumer: string) => void

// These imports select a compiled fixture, an installed example, or a reviewed
// model. Their checkout inputs are declared separately in inputs.mts.
const computed = new Set([
  'components/documentation-site/test/public-site.spec.ts',
  'components/group-runner/examples/delegate.test.mts',
  'components/group-scheduler/examples/team.test.mts',
  'components/group-testing/test/consumer.test.ts',
  'components/verify/tools/models.mts',
])

const sourceImports = reuseImports((file, code) => {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest)
  const names: string[] = []
  const record = (value: string) => {
    if (value.startsWith('.')) names.push(value)
  }
  function visit(node: import('typescript').Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = node.moduleSpecifier
      if (specifier && ts.isStringLiteralLike(specifier)) record(specifier.text)
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)) {
      record(node.argument.literal.text)
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const arg = node.arguments[0]
      if (arg && ts.isStringLiteralLike(arg)) record(arg.text)
      else if (!computed.has(file)) throw Error('Declare the inputs of the computed import in ' + file)
    } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL') {
      const arg = node.arguments?.[0]
      if (arg && ts.isStringLiteralLike(arg)) record(arg.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return names
})

function linkSource(tree: Tree, file: string, code: string, add: Edge) {
  for (const value of sourceImports(file, code)) {
    const path = posix.join(posix.dirname(file), value)
    add(path, file)
    const original = path.replace(/\.([cm]?)js$/, '.$1ts')
    if (original !== path && tree.has(original)) add(original, file)
    if (!posix.extname(path)) for (const suffix of ['.ts','.mts','.js','.mjs','/index.ts','/index.js'])
      if (tree.has(path + suffix)) add(path + suffix, file)
  }
}

function graph(tree: Tree) {
  const edges = new Map<string, Set<string>>()
  function edge(input: string, consumer: string) {
    if (!edges.has(input)) edges.set(input, new Set())
    edges.get(input)!.add(consumer)
  }
  for (const [path, entry] of tree) {
    if (componentSource.test(path)) {
      linkSource(tree, path, entry.code, edge)
      addManifestReads(tree, path, edge)
    }
    addFileReads(path, edge)
  }
  return edges
}

/** Resolve one revision for a single plan, including lookups for individual edits. */
export function affectedBy(tree: Tree) {
  const edges = graph(tree)
  return (changed: string[]) => {
    const seen = new Set(changed)
    for (const input of seen) for (const next of edges.get(input) ?? []) seen.add(next)
    return seen
  }
}
