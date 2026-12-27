/** An approved owner endpoint and the authenticated scope of the original change. Use a URL without credentials or query data. */
export type HttpTarget = Readonly<{
  url: string, owner: string, operation: string, major: number
  viewer: string, project: string, revision: string, permission: string
}>

/** The host binds the key and content before submission and authenticates the exact destination. */
export type HttpPort = {
  target: HttpTarget
  /** Return the same target only when the viewer still has permission for this phase. */
  current(phase: 'send' | 'receive', key: string): HttpTarget | undefined
  /** Issue one request with no retry or redirect. Only return notSent when the owner cannot have received it. */
  request(request: Request, target: HttpTarget): Promise<Response | 'notSent'>
}

type Binding<I, O> = {
  owner: string, id: string, major: number
  parseIn(value: unknown): I
  parseOut(value: unknown, status: number): O
}

type Failure = 'invalidInput' | 'unsupportedMajor' | 'undeclaredOperation' | 'cancelledBeforeDispatch'
  | 'notSent' | 'denied' | { status: 'uncertain' | 'invalidReply', target: HttpTarget, key: string }

const fields = ['url', 'owner', 'operation', 'major', 'viewer', 'project', 'revision', 'permission'] as const
const text = (s: unknown) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()

function capture(source: HttpTarget) {
  if (!source || !fields.every(k => Object.hasOwn(source, k))) return
  const { url, owner, operation, major, viewer, project, revision, permission } = source
  if (![url, owner, operation, viewer, project, revision, permission].every(text)) return
  const parsed = URL.parse(url)
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username || parsed.password || parsed.search || parsed.hash || parsed.href !== url) return
  return Object.freeze({ url, owner, operation, major, viewer, project, revision, permission })
}

function matches(target: HttpTarget, value: HttpTarget | undefined) {
  return value && fields.every(k => Object.hasOwn(value, k) && target[k] === value[k])
}

/**
 * Bind one approved HTTP POST. Send the project, key and decoded input as JSON. Never retry or switch transport.
 * @param binding - The owner's throwing decoders. parseOut handles success and declared errors using the HTTP status.
 * @param port - Authenticates the intended viewer and destination. The owner checks the grant at the effect.
 * @returns A typed owner answer, a refusal or the original key and target to reconcile after a possible write.
 * A denial that reports an unknown outcome keeps that original key even after access is revoked.
 */
export function httpTransport<I, O>(binding: Binding<I, O>, port: HttpPort) {
  const { owner, id, major, parseIn, parseOut } = binding
  const target = capture(port.target)
  const send = port.request
  const selected = () => {
    if (!Object.hasOwn(binding, 'owner') || !Object.hasOwn(binding, 'id') ||
        owner !== binding.owner || id !== binding.id || owner !== target?.owner || id !== target.operation) {
      return 'undeclaredOperation'
    }
    if (!Object.hasOwn(binding, 'major') || major !== 1 || major !== binding.major || major !== target.major) {
      return 'unsupportedMajor'
    }
  }
  return async (input: I, key: string, signal?: AbortSignal): Promise<O | Failure> => {
    if (!text(key)) return 'invalidInput'
    let body
    try {
      const request = parseIn(input)
      if (request === undefined) return 'invalidInput'
      body = JSON.stringify({ project: target?.project, key, input: request })
    } catch {
      return 'invalidInput'
    }
    if (!target) return 'denied'
    const mismatch = selected()
    if (mismatch) return mismatch
    if (signal?.aborted) return 'cancelledBeforeDispatch'

    const current = (phase: 'send' | 'receive') => {
      try {
        return matches(target, port.current(phase, key)) && matches(target, port.target) &&
          port.request === send && !selected()
      } catch {
        return false
      }
    }
    if (!current('send')) return 'denied'
    if (signal?.aborted) return 'cancelledBeforeDispatch'
    const request = new Request(target.url, {
      method: 'POST', body, headers: { 'content-type': 'application/json' }, credentials: 'omit', redirect: 'error', signal,
    })
    const uncertain = { status: 'uncertain', key, target } as const
    const invalid = { status: 'invalidReply', key, target } as const
    const visible = () => !signal?.aborted && current('receive')
    const submit = async (): Promise<O | Failure> => {
      const response = await send.call(port, request, target)
      if (response === 'notSent') return response
      const { status } = response
      if (!visible() || response.redirected || (response.url && response.url !== target.url) ||
          status === 0 || status === 408 || status >= 500 || (status >= 300 && status < 400)) return uncertain
      const denied = status === 401 || status === 403
      if (denied && response.body === null) return 'denied'
      let value: unknown
      try {
        value = await response.json()
      } catch (error) {
        if (!(error instanceof SyntaxError) || !visible()) return uncertain
        if (!denied) return invalid
        const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
        return type === 'application/json' || type?.endsWith('+json') ? uncertain : 'denied'
      }
      if (!visible()) return uncertain
      if (denied) {
        // The host can lose access after dispatch. Never decode a denial as a receipt or adopt its key.
        const unknownEdit = value !== null && typeof value === 'object' &&
          'outcome' in value && value.outcome === 'unknown'
        return unknownEdit ? uncertain : 'denied'
      }
      try {
        const result = parseOut(value, status)
        return visible() ? result : uncertain
      } catch {
        return invalid
      }
    }

    const aborted = Promise.withResolvers<typeof uncertain>()
    const stop = () => aborted.resolve(uncertain)
    signal?.addEventListener('abort', stop, { once: true })
    try {
      return await Promise.race([submit(), aborted.promise])
    } catch {
      return uncertain
    } finally {
      signal?.removeEventListener('abort', stop)
    }
  }
}
