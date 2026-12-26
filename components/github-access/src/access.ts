/** A GitHub command with purpose and visibility established by the host. A null grant means no read access. */
export type Invocation = {
  repo: string
  visibilityRef: string | null
  purpose: 'display' | 'refresh' | 'decision' | 'write'
  argv: readonly string[]
}

/** An authorized GET, normalized for a shared refresh or an independent decision read. */
export type GhRequest = {
  visibilityRef: string
  argv: readonly ['api', string, '--method', 'GET']
  mode: 'shared' | 'independent'
}

/** Submit a normalized GET through the broker that controls live request admission. */
export type GhRunner<T> = (request: GhRequest) => Promise<T>

function issueGet(argv: readonly string[], repo: string) {
  if (argv[0] !== 'api') return
  let endpoint: string | undefined
  let explicit = false
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-X' || arg === '--method') {
      if (explicit || argv[++i] !== 'GET') return
      explicit = true
    } else if (arg === '--method=GET' || arg === '-XGET') {
      if (explicit) return
      explicit = true
    } else {
      // Allow one literal resource. Fields imply POST, and even with GET
      // they change the request. Never forward arbitrary options to gh.
      if (endpoint || typeof arg !== 'string') return
      const match = /^repos\/([a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+)\/issues\/[1-9][0-9]*$/.exec(arg)
      if (!match || match[1] !== repo || /\/\.{1,2}$/.test(repo)) return
      endpoint = arg
    }
  }
  return endpoint
}

/**
 * Classify a single scoped issue GET as snapshot display, shared refresh or independent decision.
 * Deny writes and unsupported options. Classification itself sends no request.
 */
export function classifyRead({ repo, visibilityRef, argv, purpose }: Invocation) {
  const endpoint = issueGet(argv, repo)
  if (!endpoint || !visibilityRef?.trim()) return { kind: 'deny' } as const
  if (purpose === 'display') return { kind: 'snapshot', endpoint, visibilityRef } as const
  if (purpose !== 'refresh' && purpose !== 'decision') return { kind: 'deny' } as const

  const mode = purpose === 'refresh' ? 'shared' : 'independent'
  return {
    kind: mode,
    /** Send the normalized read through the broker, returning `unavailable` on failure. */
    async run<T>(broker: GhRunner<T>) {
      try {
        const value = await broker({ mode, visibilityRef, argv: ['api', endpoint, '--method', 'GET'] })
        return { kind: 'ok', value } as const
      } catch {
        return { kind: 'unavailable' } as const
      }
    },
  } as const
}
