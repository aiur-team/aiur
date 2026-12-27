import type * as T from 'typescript'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isAbsolute } from 'node:path'

// Use the same reviewed compiler as the website lock. Never load project plugins or config.
const compiler = '3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675'
const load = createRequire(import.meta.url)

function pathToCompiler() {
  const configured = process.env.AIUR_TYPESCRIPT
  if (configured && isAbsolute(configured)) return configured
  if (!configured) {
    try { return load.resolve('typescript/lib/typescript.js') } catch { /* No local copy. */ }
  }
  throw Error('Set AIUR_TYPESCRIPT to the absolute path of the reviewed TypeScript 5.9.3 lib/typescript.js.')
}

const file = pathToCompiler()
if (createHash('sha256').update(readFileSync(file)).digest('hex') !== compiler) {
  throw Error('Expected the reviewed TypeScript 5.9.3 compiler. Check AIUR_TYPESCRIPT.')
}
export const ts: typeof import('typescript') = load(file)
export const compilerVersion = ts.version

export interface Entry {
  name: string
  kind: 'function' | 'type' | 'interface' | 'constant' | 'class'
  line: number
  summary: string
  signature: string
  parameters?: [string, string][]
  returns?: string
  throws?: string[]
}

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed })
// Parsing alone also accepts executable expressions in some type positions.
// Check the retained shape after removing function bodies and parameter defaults.
function checkSignature(node: T.Node) {
  if (ts.isComputedPropertyName(node) || ts.isDecorator(node) || ts.isBlock(node) ||
      ts.isArrowFunction(node) || ts.isCallExpression(node) || ts.isNewExpression(node) ||
      ('initializer' in node && node.initializer !== undefined)) {
    throw Error('Use a static public type without executable expressions or initializers.')
  }
  ts.forEachChild(node, checkSignature)
}

function show(node: T.Node) {
  checkSignature(node)
  return printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile())
}
const factory = ts.factory
type Shape = Pick<Entry, 'name' | 'kind' | 'signature'>

function binding(name: T.BindingName): T.BindingName {
  if (ts.isIdentifier(name)) return name
  function plain(item: T.BindingElement) {
    if (item.propertyName && ts.isComputedPropertyName(item.propertyName)) {
      throw Error('Use a stable property name in the public parameter list.')
    }
    return factory.updateBindingElement(item, item.dotDotDotToken, item.propertyName, binding(item.name), undefined)
  }
  return ts.isObjectBindingPattern(name) ? factory.updateObjectBindingPattern(name, name.elements.map(plain))
    : factory.updateArrayBindingPattern(name, name.elements.map(item => ts.isBindingElement(item) ? plain(item) : item))
}

// Initializers can run code or contain credentials. Only describe optionality.
function parameters(items: T.NodeArray<T.ParameterDeclaration>) {
  return items.map(p => factory.updateParameterDeclaration(
    p, undefined, p.dotDotDotToken, binding(p.name),
    p.initializer ? factory.createToken(ts.SyntaxKind.QuestionToken) : p.questionToken,
    p.type, undefined,
  ))
}

function functionShape(fn: T.FunctionDeclaration): Shape {
  if (!fn.name) throw Error('Give the exported function a name.')
  const declaration = factory.updateFunctionDeclaration(fn,
    fn.modifiers?.filter(m => m.kind === ts.SyntaxKind.AsyncKeyword), fn.asteriskToken, fn.name,
    fn.typeParameters, parameters(fn.parameters), fn.type, undefined)
  return { name: fn.name.text, kind: 'function', signature: show(declaration).replace(/;$/, '') }
}

function classShape(node: T.ClassDeclaration): Shape {
  if (!node.name) throw Error('Give the exported class a name.')
  for (const base of node.heritageClauses ?? []) for (const item of base.types) {
    let target = item.expression
    while (ts.isPropertyAccessExpression(target)) target = target.expression
    if (!ts.isIdentifier(target)) throw Error('Use a named base class or interface.')
  }
  const members: T.ClassElement[] = []
  for (const member of node.members) {
    if (ts.isClassStaticBlockDeclaration(member) || ts.isSemicolonClassElement(member)) continue
    if (member.name && ts.isPrivateIdentifier(member.name)) continue
    if (ts.getCombinedModifierFlags(member) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) continue
    if (ts.getJSDocTags(member).some(tag => tag.tagName.text === 'internal')) continue
    if (ts.isConstructorDeclaration(member)) {
      if (member.parameters.some(p => ts.isParameterPropertyDeclaration(p, member))) {
        throw Error('Declare fields separately from constructor parameters.')
      }
      members.push(factory.updateConstructorDeclaration(member, member.modifiers, parameters(member.parameters), undefined))
    } else if (ts.isMethodDeclaration(member)) {
      members.push(factory.updateMethodDeclaration(member, member.modifiers, member.asteriskToken, member.name,
        member.questionToken, member.typeParameters, parameters(member.parameters), member.type, undefined))
    } else if (ts.isGetAccessorDeclaration(member)) {
      members.push(factory.updateGetAccessorDeclaration(member, member.modifiers, member.name, [], member.type, undefined))
    } else if (ts.isSetAccessorDeclaration(member)) {
      members.push(factory.updateSetAccessorDeclaration(member, member.modifiers, member.name, parameters(member.parameters), undefined))
    } else if (ts.isPropertyDeclaration(member)) {
      members.push(factory.updatePropertyDeclaration(member, member.modifiers, member.name, member.questionToken, member.type, undefined))
    } else throw Error('Use a supported public class member.')
  }
  const declaration = factory.updateClassDeclaration(node, node.modifiers, node.name, node.typeParameters, node.heritageClauses, members)
  return { name: node.name.text, kind: 'class', signature: show(declaration).replace(/^export (?:default )?/, '') }
}

function shape(node: T.Statement): Shape {
  if (ts.isFunctionDeclaration(node)) return functionShape(node)
  if (ts.isClassDeclaration(node)) return classShape(node)
  if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) {
    if (node.getText().includes('@internal')) throw Error('Separate internal members from the public type.')
    return {
      name: node.name.text, kind: ts.isInterfaceDeclaration(node) ? 'interface' : 'type',
      signature: show(node).replace(/^export /, '').replace(/;$/, ''),
    }
  }
  if (ts.isVariableStatement(node) && node.declarationList.flags & ts.NodeFlags.Const) {
    const [decl] = node.declarationList.declarations
    if (node.declarationList.declarations.length === 1 && ts.isIdentifier(decl.name)) {
      const name = decl.name.text
      const suffix = decl.type ? ': ' + show(decl.type) : ''
      return { name, kind: 'constant', signature: 'const ' + name + suffix }
    }
  }
  throw Error('Use a direct, named export per documented declaration or mark the helper @internal.')
}

const words = (doc: T.JSDoc | T.JSDocTag) =>
  (ts.getTextOfJSDocComment(doc.comment) ?? '').trim().replace(/\s+/g, ' ')

function description(doc: T.JSDoc | undefined) {
  if (doc?.tags?.some(t => t.tagName.text === 'internal')) return null
  const summary = doc && words(doc)
  if (!summary) throw Error('Add a /** Caller-facing summary. */ or mark the helper @internal.')
  const parameters: [string, string][] = []
  const failures: string[] = []
  let returns: string | undefined
  for (const tag of doc.tags ?? []) {
    const text = words(tag).replace(/^-\s*/, '')
    if (ts.isJSDocThrowsTag(tag)) {
      const type = tag.typeExpression?.type
      if (type || text) failures.push([type && show(type), text].filter(Boolean).join(' — '))
    }
    if (!text) continue
    if (ts.isJSDocParameterTag(tag)) parameters.push([tag.name.getText(), text])
    if (ts.isJSDocReturnTag(tag)) returns = text
  }
  return { summary, parameters: parameters.length ? parameters : undefined, returns,
    throws: failures.length ? failures : undefined }
}

function exported(node: T.Statement) {
  if (ts.isExportAssignment(node) || ts.isExportDeclaration(node)) return true
  return ts.canHaveModifiers(node) && ts.getModifiers(node)?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)
}

/** Parse one source file in isolation, returning publishable declarations and any blocking diagnostics. */
export function inspect(file: string, text: string) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const line = (start: number) => source.getLineAndCharacterOfPosition(start).line + 1
  const entries: Entry[] = []
  const errors: string[] = []
  // The pinned parser reports syntax diagnostics on its syntax tree, without resolving imports.
  const diagnostics = (source as T.SourceFile & { parseDiagnostics: readonly T.Diagnostic[] }).parseDiagnostics
  for (const issue of diagnostics) {
    errors.push(file + ':' + line(issue.start ?? 0) + ' ' + ts.flattenDiagnosticMessageText(issue.messageText, ' '))
  }
  for (const node of source.statements.filter(exported)) {
    const start = line(node.getStart(source))
    try {
      const docs = description(ts.getJSDocCommentsAndTags(node).find(ts.isJSDoc))
      if (docs) entries.push({ ...shape(node), line: start, ...docs })
    } catch (error) {
      errors.push(file + ':' + start + ' ' + (error as Error).message)
    }
  }
  return { entries, errors }
}
