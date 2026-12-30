import type { Authority, Project } from './open.ts'

const text = { type: 'string' }, integer = { type: 'integer' }, flag = { type: 'boolean' }
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: 'object', properties, required, additionalProperties: false })
const strings = { type: 'array', items: text }
const review = object({
  mode: text, cards: { type: 'array', items: object({ id: text, label: text }) },
})
const reviewCommand = object({
  command_id: text, responder: text, receipt: text, optionsHash: text,
  review: object({
    likes: { type: 'array', items: object({ id: text, note: text }, ['id']) },
    dislikes: { type: 'array', items: object({ id: text, reason: text }, ['id']) },
    notes: text, primary: text, reviewAgain: flag, verdict: text,
  }, ['likes', 'dislikes', 'reviewAgain']),
})
const read = { owner: 'request-service', major: 1, effect: 'read', errorCodes: ['invalid', 'forbidden', 'unavailable'] }
const page = { limit: integer, cursor: text }, detail = { id: text, revision: integer }
const listRef = 'request-service/list', showRef = 'request-service/read'

/** Select these BO-04 declarations to discover unanswered Requests and inspect a revision without loading the journal. */
export const requestCommands = [
  {
    ...read, operation: 'request.list', inputSchema: object(page, ['limit']),
    resultSchema: object({
      items: { type: 'array', items: object({ request_id: text, revision: integer, createdMs: integer }) },
      next: text, coverage: object({ complete: flag, gaps: strings }),
    }, ['items', 'coverage']),
    examples: [{ input: { limit: 10 }, result: { items: [], coverage: { complete: true, gaps: [] } } }],
    cli: {
      path: ['request', 'list'], options: page, entryRef: listRef,
      help: 'List unanswered Requests. Pass next as --cursor to continue.',
      example: 'aiur request list --limit 10',
    },
  },
  {
    ...read, operation: 'request.read', inputSchema: object(detail, ['id']),
    resultSchema: object({
      request_id: text, revision: integer, question: text, options: strings, evidenceHash: text, optionsHash: text,
      blocking: flag, provisionalOption: text, requiredEffect: object({ step: text, reason: text }),
      responder: object({ user: text, executor: text }, ['user']),
      review, reviewCommand,
      command: object({ command_id: text, choice: text, responder: text, receipt: text }),
    }, ['request_id', 'revision', 'question', 'options', 'evidenceHash', 'optionsHash', 'blocking', 'responder']),
    examples: [{ input: { id: 'design' }, error: 'unavailable' }],
    cli: {
      path: ['request', 'show'], options: detail, entryRef: showRef,
      help: 'Read the latest Request or pin a revision with --revision. A visible decision is not a submission receipt.',
      example: 'aiur request show --id design',
    },
  },
]

type Scope = { project: string, actor: string | object, grant: string | object }
type ViewerScope = Scope & { actor: string }

/**
 * The host authenticates one reader and binds the transaction to that same project, actor and grant.
 * Change revision when the reader's access changes. Check live permission inside each transaction.
 */
export interface RequestViewer extends ViewerScope {
  readonly revision: string
  transact<T>(permission: 'request:read', decide: (project: Project, actor: string, now: number) => T):
    T | 'forbidden' | 'unavailable'
}

type Authorize = (scope: ViewerScope) => RequestViewer | undefined
type Owner = typeof import('./open.ts').request
type Reply = { ok: true, value: unknown } | { ok: false, code: string }
type Fingerprint = (id: string) => string

function present(x: unknown): x is string {
  return typeof x === 'string' && !!x.trim()
}

function positive(x: unknown): x is number {
  return typeof x === 'number' && Number.isSafeInteger(x) && x > 0
}

// Bind the owner's continuation to this reader. A cursor neither conveys access nor contains the grant.
function list(request: Owner, auth: Authority, input: Record<string, unknown>, fingerprint: Fingerprint) {
  const { limit, cursor } = input
  if (!positive(limit)) return 'invalid'
  const token = (id: string) => 'v1.' + fingerprint(id) + '.' + Buffer.from(id).toString('base64url')
  let after: string | undefined
  if (cursor !== undefined) {
    if (!present(cursor)) return 'invalid'
    after = Buffer.from(cursor.slice(cursor.lastIndexOf('.') + 1), 'base64url').toString()
    if (!present(after) || cursor !== token(after)) return 'invalid'
  }
  const result = request.list(auth, { limit, unresolved: true, cursor: after })
  if (typeof result === 'string' || result.next === undefined) return result
  return { ...result, next: token(result.next) }
}

function show(request: Owner, auth: Authority, { id, revision }: Record<string, unknown>) {
  if (!present(id) || (revision !== undefined && !positive(revision))) return 'invalid'
  const result = request.read(auth, id, revision)
  if (typeof result === 'string') return result
  return result.request_id === id && (revision === undefined || revision === result.revision) ? result : 'unavailable'
}

/**
 * Supply this lookup to the CLI with the selected requestCommands. No owner is opened by help or lookup.
 * Resolve a single authenticated viewer at invocation time. Missing or ambiguous readers have no access.
 */
export function bindRequestReads(authorize: Authorize) {
  return (entryRef: string) => {
    if (entryRef !== listRef && entryRef !== showRef) return
    const listing = entryRef === listRef
    const identity = { owner: 'request-service', major: 1, operation: listing ? 'request.list' : 'request.read' }
    return { ...identity, async load() {
      const { request } = await import('./open.ts')
      const { createHash } = await import('node:crypto')
      function invoke(input: unknown, scope: Scope): Reply {
        const denied = { ok: false as const, code: 'forbidden' }
        const { project, actor, grant } = scope
        if (!present(project) || !present(actor) || !grant || (typeof grant === 'string' && !present(grant))) return denied
        const viewer = authorize({ project, actor, grant })
        if (!viewer || !present(viewer.revision)) return denied
        const revision = viewer.revision
        const current = () => viewer.project === project && viewer.actor === actor && viewer.grant === grant &&
          viewer.revision === revision && scope.project === project && scope.actor === actor && scope.grant === grant
        if (!current()) return denied
        const auth: Authority = {
          project,
          transact(permission, decide) {
            if (permission !== 'request:read') return 'forbidden'
            return viewer.transact(permission, (state, as, now) =>
              current() && as === actor ? decide(state, actor, now) : 'forbidden' as const)
          },
        }
        const options = listing ? page : detail
        if (!input || typeof input !== 'object' || Object.keys(input).some(key => !Object.hasOwn(options, key))) {
          return { ok: false, code: 'invalid' }
        }
        const fields = input as Record<string, unknown>
        const fingerprint = (id: string) =>
          createHash('sha256').update(JSON.stringify([project, actor, revision, id])).digest('base64url')
        const result = listing ? list(request, auth, fields, fingerprint) : show(request, auth, fields)
        if (!current()) return denied
        return typeof result === 'string' ? { ok: false, code: result } : { ok: true, value: result }
      }
      return { ...identity, invoke }
    } }
  }
}
