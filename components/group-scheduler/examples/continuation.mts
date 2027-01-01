import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { posix } from 'node:path'
import { isDeepStrictEqual as same } from 'node:util'
import { compare, snapshot, type Tree } from '../../../scripts/ci/revisions.mts'
import type { Assignment, openDesk } from '../../work-claims/examples/desk.mts'
import type { Continuation } from './continuation-join.mts'
import { type QueuePage, readQueue } from './queue.mts'
import type * as Compiler from 'typescript'

export { join, type Continuation } from './continuation-join.mts'

/** What the caller kept when the desk confirmed this worker. */
export type Confirmed = {
  assignment: Assignment
  /** The queue that the task came from. */
  queue: Pick<QueuePage, 'queue' | 'project'>
  /** The real path of the one checkout that holds the work, exactly as its check record names it. Only the worker's side needs it. */
  checkout?: string
  /**
   * Files of the procedure that the worker agreed to, such as its guide and its helper command. Add each file that they open
   * and that CI's graph does not know. Nothing else records what the procedure opens.
   */
  procedure: readonly string[]
  /** The exact command that owns the checks of this work. Only the worker's side needs it. */
  command?: string
}

/** The text of each assigned file, or null if it does not exist yet. */
export type Work = Readonly<Record<string, string | null>>

/** What the command that owns the checks recorded on this machine. An empty list alone never says that nothing ran. */
export type Checks =
  /** No check has run yet. Name everything that already happened and cannot be accounted for. */
  | { ran: false, unaccounted: readonly string[] }
  /**
   * One complete run. `reads` names every repository file that it opened, as a plain path from the root. Only an assigned file
   * that is no code, such as a guide, may be missing. Node never opens a type or an import that the run did not reach. The texts
   * show those. `gaps` names what the record could not see, such as another program or the content of a folder.
   */
  | { ran: true, checkout: string, command: string, work: string, reads: readonly string[], gaps: readonly string[],
    /** The full first base that every other file of the checkout still has. */
    revision: { base: string }
    /** The test files that ran. What they use counts like an input of the work. */
    selection: readonly string[] }

/** Bind a check record to the text that it checked. */
export const workDigest = (work: Work) =>
  createHash('sha256').update(JSON.stringify(Object.entries(work).sort(([a], [b]) => a < b ? -1 : 1))).digest('hex')

/** Current facts. Leave out what could not be read. A missing fact is never a yes. */
export type Observed = {
  /** The newest V1 commit. The current directory is the root of a trusted clone that contains it and the first base. */
  tip?: string
  /** The published queue with all claims of this desk. */
  page?: QueuePage
  /** The digest of the task as the queue describes it now, made with the first base. */
  packetDigest?: string
  /**
   * What the worker's agreement for this assignment says about other changes on V1. It can be private to the worker. The lead
   * then says `elsewhere`, and the worker's own question has to show it.
   */
  landings?: 'unrelated' | 'none' | 'elsewhere'
  /** Whether the worker has already said that it returns or withdraws, also when the desk has not recorded it. */
  returned?: boolean
  /**
   * Evidence from the worker's own machine, which stays there. The lead has none and says `elsewhere`.
   * Only a start may go on before the first check.
   */
  local?: 'elsewhere' | { stage: 'start' | 'verify' | 'ready', checkout: string, work: Work, checks?: Checks }
}

type Answer = Continuation extends infer A ? A extends unknown ? Omit<A, 'op' | 'tip'> : never : never

// Every contributor agreed to work by these.
const rules = /^(?:CONTRIBUTING|CONTRIBUTORS|SECURITY|TESTING|V1)\.md$|^\.agents\/skills\//
const component = (file: string) => file.split('/').slice(0, 2).join('/') + '/'
const script = /\.[cm]?[jt]sx?$/
/** CI's graph follows the imports of code in components only. */
const unfollowed = (file: string) => script.test(file) && !file.startsWith('components/')
const plain = (file: string) => posix.normalize(file) === file && !/^(?:\/|\.\.(?:\/|$))/.test(file)

/** The tree with the worker's own text, so that an import it only just added counts too. */
function overlay(tree: Tree, work: Work): Tree {
  const result = new Map(tree)
  for (const [file, code] of Object.entries(work)) if (code !== null) result.set(file, { oid: 'work', code })
  return result
}

type Graph = (tree: Tree) => (changed: string[]) => Set<string>
/** A package's published part. Nobody imports its tests and examples by name. */
const published = (path: string, folder: string) => path.startsWith(folder) && !/\/(?:tests?|examples|tools)\/|\.(?:test|spec)\./.test(path)
/** Follow CI's graph of imports and declared reads through both commits. It says what feeds the work and what landed on it. */
function trace(affectedBy: Graph, ts: typeof Compiler, before: Tree, after: Tree, files: readonly string[], work: Work, procedure: readonly string[], selection: readonly string[], own: boolean) {
  const trees = [overlay(before, work), overlay(after, work)], graphs = trees.map(affectedBy)
  const consumers = (paths: readonly string[]) => new Set(graphs.flatMap(graph => [...graph([...paths])]))
  const all = [...new Set(trees.flatMap(tree => [...tree.keys()]))], unwritten = files.filter(file => work[file] === null)
  // A file without text has no imports yet. Its whole component stands for it, with everything that the component uses.
  const near = all.filter(path => unwritten.some(file => path.startsWith(component(file))))
  const reaches = (path: string, targets: readonly string[]) => { const reached = consumers([path]); return targets.some(file => reached.has(file)) }
  const beside = (path: string, found: (file: string) => boolean) => all.concat(files).some(file => (!path.includes('/') || file.startsWith(posix.dirname(path) + '/')) && found(file))
  // Node reads the nearest manifest above each file, so a new one in between counts too.
  const manifest = (path: string, found: (file: string) => boolean) => posix.basename(path) === 'package.json' && beside(path, found)
  // The root and each folder can give instructions for the work below them.
  const guide = (path: string) => /^(?:AGENTS|CLAUDE)\.md$/.test(posix.basename(path)) && beside(path, file => files.includes(file))
  // CI's graph ignores imports by package name, also types and imports that no run reaches. Each stands for that whole package.
  const packages = new Map<string, Set<string>>()
  for (const tree of trees) for (const [path, { code }] of tree) {
    if (!path.startsWith('components/') || posix.basename(path) !== 'package.json') continue
    let name: unknown
    // An unreadable manifest names no package, so an import of it stays unknown.
    try { name = (JSON.parse(code) as { name?: unknown } | null)?.name } catch { continue }
    if (typeof name === 'string') packages.set(name, (packages.get(name) ?? new Set()).add(posix.dirname(path) + '/'))
  }
  const names = new Map(all.filter(path => script.test(path)).map(path => [path, new Set(trees.flatMap(tree => imported(ts, tree.get(path)?.code ?? '')))]))
  /** Everything that uses these files, also through the name of their package. */
  function users(targets: readonly string[]) {
    let found = consumers(targets)
    for (let size = -1; size !== found.size;) {
      size = found.size
      const own = [...packages].filter(([, folders]) => [...folders].some(folder => [...found].some(file => published(file, folder)))).map(([name]) => name)
      found = consumers([...found, ...all.filter(path => own.some(name => names.get(path)?.has(name)))])
    }
    return found
  }
  const unknown = new Set<string>()
  function withPackages(targets: readonly string[], report: boolean) {
    const found = new Set(targets), done = new Set<string>()
    for (let size = -1; size !== found.size;) {
      size = found.size
      for (const path of all) {
        if (done.has(path) || !script.test(path) || !reaches(path, [...found])) continue
        done.add(path)
        for (const name of names.get(path)!) {
          const folders = packages.get(name)
          if (!folders && report) unknown.add(path + ' imports ' + name)
          for (const folder of folders ?? []) for (const file of all) if (published(file, folder)) found.add(file)
        }
      }
    }
    return [...found]
  }
  const helpers = withPackages(procedure, true), sources = withPackages([...files, ...near, ...selection], own)
  // These count whatever the work says. The rest depends on its text, which only the worker has.
  const firm = (path: string) => rules.test(path) || guide(path) || reaches(path, helpers) || manifest(path, file => files.includes(file) || helpers.includes(file))
  const known = new Map<string, boolean>()
  function used(path: string) {
    if (!known.has(path)) known.set(path, firm(path) || reaches(path, sources))
    return known.get(path)!
  }
  const feeds = (path: string) => used(path) || manifest(path, used)
  const landed = compare(before, after), callers = users(files)
  return {
    feeds, inputs: () => all.filter(path => !files.includes(path) && feeds(path)).sort(),
    changed: landed.find(path => callers.has(path) || (own ? feeds(path) : firm(path))), reached: landed.find(feeds),
    /** Imports of a project package that V1 does not have. */
    unknown: [...unknown],
    /** Code in components that the written files import, whatever it opens itself. */
    below: all.filter(path => script.test(path) && !unfollowed(path) && !files.includes(path) && reaches(path, files.filter(file => work[file] !== null))),
    /** Code that nobody followed any further. */
    blind: [...new Set([...files, ...procedure, ...all])].filter(path => unfollowed(path) &&
      (files.includes(path) || reaches(path, own ? [...sources, ...helpers] : helpers))),
  }
}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 2 ** 26, stdio: ['ignore', 'pipe', 'ignore'] })
/** The project packages that code names, as a value, a type or a later import. */
function imported(ts: typeof Compiler, text: string) {
  if (!text.includes('@aiur/')) return []
  const names = new Set<string>()
  function visit(node: Compiler.Node) {
    const name = ts.isStringLiteralLike(node) && /^@aiur\/[\w-]+(?=\/|$)/.exec(node.text)?.[0]
    if (name) names.add(name)
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile('code.mts', text, ts.ScriptTarget.Latest, true))
  return [...names]
}

/** Node's modules that open no file by themselves, apart from the few calls of its test runner named below, and the harmless parts of `process`. */
const pure = /^node:(?:assert(?:\/strict)?|crypto|path|test|url|util)$/, plainProcess = /^(?:cwd|env|exitCode|platform)$/
/**
 * Whether code can lead to a file that nobody sees: an unknown import, a module that opens files, or code made at run time.
 * @param followed - CI's graph follows the relative imports of this code.
 */
function leads(ts: typeof Compiler, text: string, followed: boolean) {
  const source = ts.createSourceFile('code.mts', text, ts.ScriptTarget.Latest, true)
  const known = (node?: Compiler.Node) => !!node && ts.isStringLiteralLike(node) && (pure.test(node.text) || (followed && /^\.{1,2}\//.test(node.text)))
  const ways = /^(?:constructor|eval|fileSnapshot|Function|global|globalThis|module|process|require)$/
  function visit(node: Compiler.Node): boolean {
    if (ts.isExternalModuleReference(node)) return true
    // Another name for the test runner would hide its calls.
    if (ts.isImportClause(node) && node.parent.moduleSpecifier.getText().slice(1, -1) === 'node:test' &&
      ((node.name && node.name.text !== 'test') || (node.namedBindings && ts.isNamespaceImport(node.namedBindings)))) return true
    if (ts.isImportSpecifier(node) && /^(?:run|mock)$/.test((node.propertyName ?? node.name).text)) return true
    if (ts.isPropertyAccessExpression(node) && (/^test\.(?:run|mock)$/.test(node.getText()) || /\bassert\.snapshot$/.test(node.getText()))) return true
    if (ts.isImportDeclaration(node) && !known(node.moduleSpecifier)) return true
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) return !known(node.moduleSpecifier)
    if (ts.isImportTypeNode(node) && !(ts.isLiteralTypeNode(node.argument) && known(node.argument.literal))) return true
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && !known(node.arguments[0])) return true
    if (ts.isIdentifier(node) && ways.test(node.text) &&
      !(node.text === 'process' && ts.isPropertyAccessExpression(node.parent) && plainProcess.test(node.parent.name.text))) return true
    return !!ts.forEachChild(node, visit)
  }
  return source.referencedFiles.length + source.typeReferenceDirectives.length > 0 || visit(source)
}

/** Git answers 1 for a clear no. A missing commit or a shallow clone gives no answer. */
function contains(tip: string, base: string) {
  // Elsewhere Git would list one folder only, and every other change would stay unseen.
  if (git('rev-parse', '--show-prefix').trim()) throw Error('run from the root of the clone')
  try { git('merge-base', '--is-ancestor', base, tip); return true } catch (error) {
    if ((error as { status?: number }).status === 1 && git('rev-parse', '--is-shallow-repository').trim() === 'false') return false
  }
}

const hold = (reason: string, uncovered?: string[]) => ({ decision: 'hold' as const, reason, ...(uncovered && { uncovered }) })
const fresh = (reason: string) => ({ decision: 'fresh' as const, reason })

/** Judge one look at the facts for a live, confirmed assignment. */
async function judge({ assignment, queue: source, checkout, procedure, command }: Confirmed, now: Observed): Promise<Answer> {
  const { base, scopes, workKey } = assignment, issue = Number(workKey), { tip, page, packetDigest, landings, returned, local } = now
  for (const name of ['tip', 'page', 'packetDigest', 'landings', 'returned', 'local'] as const)
    if (now[name] === undefined || now[name] === null) return hold('cannot read ' + name)
  if (!tip || !page || !local) return hold('cannot read the evidence')
  if (returned !== false) return hold(returned === true ? 'a return waits for the desk' : 'unknown returned')
  const own = local === 'elsewhere' ? undefined : local
  if (own && (!checkout || !command)) return hold('no saved checkout or command')
  if (own && own.checkout !== checkout) return hold('another checkout')
  if (own && landings === 'elsewhere') return hold('the worker has to show its own agreement')
  if (!['unrelated', 'none', 'elsewhere'].includes(landings!)) return hold('unknown landings ' + String(landings))
  if (own && !same(Object.keys(own.work).sort(), [...scopes].sort())) return hold('the work does not name exactly the assigned files')
  const queue = readQueue(page, tip)
  if (!queue) return hold('refresh queue')
  if (page.queue !== source.queue || page.project !== source.project) return hold('another queue')
  // A queue hold stops new work only. The lead also puts one on each ticket in progress.
  if (!queue.position(issue)) return hold('no longer in the queue')
  if (!page.claims.some(claim => claim.issue === issue && same([...claim.files].sort(), [...scopes].sort()))) return hold('the page does not show this claim')
  // As for a repair, its own claim does not count.
  const busy = queue.busy(issue, scopes, 'repair')
  if (busy) return hold(busy)

  if (packetDigest !== assignment.packetDigest) return fresh('the task changed')
  const partner = queue.partners(issue).find(other => page.claims.some(claim => claim.issue === other))
  if (partner) return fresh('must follow #' + partner)
  if (queue.needs(issue).length) return fresh('needs #' + queue.needs(issue).join(', #'))
  if (base !== tip && landings === 'none') return fresh('the agreement covers only the first base')
  const included = contains(tip, base), decision = own ? 'continue' as const : 'allowed' as const
  if (included === undefined) return hold('missing history')
  if (!included) return fresh('V1 does not contain the first base')
  // Nothing landed, so nothing can have reached the work.
  if (base === tip) return { decision, inputs: [] }
  const record = own?.checks
  if (record?.ran && !(Array.isArray(record.reads) && Array.isArray(record.gaps) && Array.isArray(record.selection) && record.revision?.base)) return hold('incomplete record of the checks')

  // Only a real landing needs the graph and its compiler. A helper that only joins two answers has none.
  const { affectedBy } = await import('../../../scripts/ci/consumers.mts')
  // The graph has just checked and loaded this same compiler.
  const ts: typeof Compiler = createRequire(import.meta.url)(process.env.AIUR_TYPESCRIPT ?? 'typescript/lib/typescript.js')
  const before = snapshot(base), after = snapshot(tip), lost = procedure.filter(path => !before.has(path))
  if (lost.length) return hold('the first base has no such procedure', lost)
  // The lead does not see the work. It judges the landed text and leaves new imports to the worker's own question.
  const work = own?.work ?? Object.fromEntries(scopes.map(file => [file, before.get(file)?.code ?? null]))
  const { changed, reached, feeds, blind, unknown, below, inputs } = trace(affectedBy, ts, before, after, scopes, work, procedure, own?.checks?.ran ? own.checks.selection : [], !!own), checks = own?.checks
  const reads = checks?.ran ? checks.reads : [], other = reads.filter(path => !scopes.includes(path))
  const landed = changed ?? other.find(path => before.get(path)?.oid !== after.get(path)?.oid)
  if (landed) return fresh('V1 changed ' + landed)
  if (own) {
    if (!checks) return hold('no record of the checks')
    if (!checks.ran && own.stage !== 'start') return hold('no check has run yet')
    if (checks.ran && (checks.checkout !== checkout || checks.command !== command || checks.work !== workDigest(work))) return hold('the checks ran on other work')
    if (checks.ran && checks.revision.base !== base) return hold('the checks ran on another base')
  }
  const ends = (path: string) => before.has(path) && !scopes.includes(path) && !leads(ts, git('show', base + ':' + path), false)
  const ran = checks?.ran ? [...new Set([...scopes, ...checks.selection])] : []
  const gaps = !checks ? [] : checks.ran ? checks.gaps : checks.unaccounted
  // Before the first check, only the text of the work and of its imports can say what they open. A file without text has used nothing yet.
  const unseen = checks?.ran !== false ? [] : [...scopes.filter(path => script.test(path) && !!work[path] && leads(ts, work[path], true)),
    ...below.filter(path => leads(ts, before.get(path)?.code ?? '', true))]
  const unopened = ran.filter(path => script.test(path) && work[path] !== null && !reads.includes(path)).map(path => path + ' was not opened')
  const absent = ran.filter(path => !scopes.includes(path) && !before.has(path)).map(path => path + ' is not on the first base')
  const uncovered = [...new Set([...gaps, ...absent, ...unknown, ...unseen, ...unopened, ...blind.filter(path => !ends(path)), ...other.filter(path => !plain(path) || !feeds(path))])].sort()
  return uncovered.length ? hold('inputs that nobody declared or recorded', uncovered) : { decision, inputs: inputs(), ...(!own && reached && { reached }) }
}

/**
 * Decide whether a confirmed worker goes on after V1 moved. Project and contributor workers use this one decision.
 * It writes nothing to the desk, the queue or the work. A changed rank orders new work and never ends this one.
 * @param observe - Reads every fact again. It runs before and after the comparison, and any answer but `hold` needs both to agree.
 */
export async function continueWork(op: string, confirmed: Confirmed | undefined, desk: Pick<ReturnType<typeof openDesk>, 'lookup'>,
  observe: () => Promise<Observed>): Promise<Continuation> {
  let tip: string | undefined
  async function ask(): Promise<Answer> {
    const row = desk.lookup(op)
    if (!row && !confirmed) return { decision: 'unconfirmed', reason: 'select from the current page' }
    if (row?.status === 'reserved') return hold('delivery is not confirmed')
    if (!row || !confirmed) return hold('the desk and the caller disagree about this operation')
    if (!same(row.assignment, confirmed.assignment)) return hold('another assignment')
    if (row.status !== 'acknowledged') return hold('already returned')
    if (!row.live) return hold('lease ended')
    const now = structuredClone(await observe())
    tip = now.tip
    const answer = await judge(structuredClone(confirmed), now)
    return answer.decision === 'hold' || (same(await observe(), now) && same(desk.lookup(op), row)) ? answer : hold('something moved during the check')
  }
  const answer = await ask().catch(error => hold('cannot read the evidence: ' + (error instanceof Error ? error.message.split('\n')[0] : 'unknown')))
  return { op, ...tip && { tip }, ...answer }
}
