type Target = { provider: string, instance: string, project: string, nativeId: string }
type Request = Target & { fields: readonly string[], cursor?: string }
type Evidence<T> = {
  items: readonly T[]
  coverage: 'complete' | 'partial' | 'stale' | 'unavailable' | 'unknown'
}

/** One tracker revision with explicit coverage. Omit the generation unless the provider can establish it. */
export type Page = Target & {
  revision: string
  state: string
  reason?: string
  generation?: string
  values: Record<string, unknown>
  labels?: Evidence<string>
  prerequisites?: Evidence<Target>
  history?: Evidence<unknown> & { next?: string }
  capabilities?: readonly string[]
}

function reference({ provider, instance, project, nativeId }: Target) {
  const parts = [provider, instance, project, nativeId]
  return parts.every(part => typeof part === 'string' && part.trim()) ? JSON.stringify(parts) : undefined
}

/**
 * Read a revision-bound page and distinguish inaccessible tickets from unmapped states.
 * @param fetchPage - Authorize each read independently, even when the cursor matches.
 */
export async function read(request: Request, fetchPage: (request: Request) => Promise<Page | null>) {
  const inaccessible = { kind: 'inaccessible' } as const
  const { cursor, ...target } = request
  const ref = reference(target)
  if (!ref) return inaccessible

  let expectedRevision: string | undefined
  if (cursor !== undefined) {
    try {
      const token = JSON.parse(cursor)
      if (token.ref !== ref || typeof token.revision !== 'string' ||
          typeof token.next !== 'string' || !token.next) return inaccessible
      expectedRevision = token.revision
      request = { ...target, cursor: token.next }
    } catch {
      return inaccessible
    }
  }

  const page = await fetchPage(request).catch(() => null)
  if (!page || reference(page) !== ref || !page.revision?.trim() ||
      (expectedRevision !== undefined && page.revision !== expectedRevision)) return inaccessible

  const { state, reason, revision, generation, labels, prerequisites, history } = page
  const lifecycle = state === 'open' ? 'Open' : state === 'in_progress' ? 'Active'
    : state === 'closed' ? 'Done' : undefined
  if (!lifecycle) return { kind: 'unmapped', ref, revision, state, reason } as const

  const fields = [...new Set(target.fields)]
  const supported = (key: string) => Object.hasOwn(page.values, key)
  const dependencies = Array.isArray(prerequisites?.items)
    ? Array.from(prerequisites.items, item => item ? reference(item) : undefined) : undefined
  const invalidDependency = dependencies?.includes(undefined)
  return {
    kind: 'ok', ref, revision, state, lifecycle, reason,
    values: Object.fromEntries(fields.filter(supported).map(key => [key, page.values[key]])),
    unsupported: fields.filter(key => !supported(key) && !(key === 'prerequisites' && prerequisites)),
    labels: labels?.items,
    prerequisites: dependencies?.filter(id => id !== undefined),
    generation: generation?.trim() ? generation : undefined,
    history: history?.items,
    next: history?.next ? JSON.stringify({ ref, revision, next: history.next }) : undefined,
    coverage: {
      labels: labels?.coverage ?? 'unknown',
      prerequisites: !dependencies || invalidDependency ? 'unknown' : prerequisites?.coverage ?? 'unknown',
      incarnation: generation?.trim() ? 'complete' : 'unknown',
      history: history?.next && history.coverage === 'complete' ? 'partial' : history?.coverage ?? 'unknown',
    },
    capabilities: page.capabilities ?? [],
  } as const
}
