/** Canonical repository identity on one host, one process instance and one applied generation. */
export type ProjectInstance = Readonly<{ host: string, project: string, instance: string, generation: string }>

type Request = { host: string, instance?: string } & (
  { action: 'inspect', project?: string } |
  { action: 'pause' | 'resume' | 'reload', project: string, key: string, expectedGeneration: string, settingsRevision?: string }
)

/**
 * Return one current view for the authenticated caller, host and action. Scopes name stable project IDs.
 * Change grantRevision when the actor, active selection or grants change. Only the host may prebind an instance.
 */
export type ProjectRegistry = (host: string, action: Request['action']) => {
  grantRevision: string
  projects: readonly string[]
  entries: readonly ProjectInstance[]
  bound?: string
} | undefined

/** A scoped owner call. A delayed child must supply its original identity before delivery. */
export type ProjectContext = ProjectInstance & {
  /** Separate storage for every generation, even for identical ticket numbers. */
  storageKey(item: string): string
  /** Deliver synchronously only if the source, selection, generation and grant still match. */
  receive(source: ProjectInstance | undefined, deliver: () => void): boolean
}

const named = (s: unknown) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()

function select(request: Request, registry: ProjectRegistry) {
  const { host, project, instance, action } = request
  if (!named(host) || !['inspect', 'pause', 'resume', 'reload'].includes(action)) return 'denied'
  let view
  try {
    view = registry(host, action)
  } catch {
    return 'denied'
  }
  if (!view || !named(view.grantRevision) || !Array.isArray(view.projects) || !view.projects.length) return 'denied'
  const { bound, projects, grantRevision, entries } = view
  if (!Array.isArray(entries) || (bound !== undefined && !named(bound))) return 'denied'
  if (instance !== undefined && bound !== undefined && instance !== bound) return 'ambiguous'
  const wanted = instance === undefined ? bound : instance
  if (action !== 'inspect' && (project === undefined || wanted === undefined)) return 'ambiguous'
  if ((project !== undefined && !named(project)) || (wanted !== undefined && !named(wanted))) return 'unknown-project'
  const matches = entries.filter(row => row?.host === host && projects.includes(row.project) &&
    (project === undefined || project === row.project) && (wanted === undefined || wanted === row.instance))
  if (!matches.length) return 'unknown-project'
  if (matches.length > 1) return 'ambiguous'
  const [row] = matches
  if (!named(row.project) || !named(row.instance) || !named(row.generation)) return 'unknown-project'
  const target = { host, project: row.project, instance: row.instance, generation: row.generation }
  if (action !== 'inspect') {
    if (!named(request.key) || !named(request.expectedGeneration)) return 'denied'
  }
  return { target, grantRevision }
}

function matches(a: ProjectInstance, b: ProjectInstance | undefined) {
  return a.host === b?.host && a.project === b.project && a.instance === b.instance && a.generation === b.generation
}

type Control = Readonly<Extract<Request, { key: string }> & { instance: string }>

/**
 * Run one scoped owner operation. Only inspection can infer a single visible target.
 * @param registry - The host's current grant and directory for this action, including any bound instance.
 * @param run - Use the selected context synchronously. The control owner checks authority and generation at the effect.
 * @param receipt - On generation mismatch only, look up the identical command for the authenticated actor.
 * Never apply a change here. Return undefined when no receipt matches.
 * @returns The owner's result or a refusal without calling it.
 */
export function projectAction<T>(
  input: Request, registry: ProjectRegistry, run: (scope: ProjectContext) => T,
  receipt?: (command: Control) => T | undefined,
) {
  const request = { ...input }
  const selection = select(request, registry)
  if (typeof selection === 'string') return selection
  const { target, grantRevision } = selection
  const { host, project, instance, generation } = target
  if (request.action !== 'inspect' && request.expectedGeneration !== generation) {
    const original = Object.freeze({ ...request, host, project, instance })
    return receipt?.(original) ?? 'stale'
  }
  const context: ProjectContext = {
    ...target,
    storageKey: item => JSON.stringify([host, project, instance, generation, item]),
    receive(source, deliver) {
      if (!matches(target, source)) return false
      const now = select(request, registry)
      if (typeof now === 'string' || now.grantRevision !== grantRevision || !matches(target, now.target)) return false
      deliver()
      return true
    },
  }
  return run(Object.freeze(context))
}
