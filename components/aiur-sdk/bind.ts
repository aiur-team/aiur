type Selection = { id: string, major: number }
type Operation<I, O, Scope> = Selection & {
  parseIn: (value: unknown) => I
  parseOut: (value: unknown) => O
  invoke: (input: NoInfer<I>, context: Scope, signal?: AbortSignal) => unknown
}

type Failure = 'invalidInput' | 'invalidReply' | 'undeclaredOperation' | 'unsupportedMajor'
  | 'cancelledBeforeDispatch' | 'unavailable'

function mismatch(binding: Selection, id: string, major: number) {
  if (!binding || !Object.hasOwn(binding, 'id') || typeof id !== 'string' || !id.trim() || binding.id !== id) {
    return 'undeclaredOperation'
  }
  if (!Object.hasOwn(binding, 'major') || !Number.isSafeInteger(major) || major < 1 || binding.major !== major) {
    return 'unsupportedMajor'
  }
}

/**
 * Bind one direct read. Each call validates input, invokes at most once and validates the reply.
 * @param selected - Trusted operation ID and major accepted by Shared Contracts for this owner.
 * @param owner - The installed operation and its synchronous throwing decoders. The owner checks
 * authority in the supplied scope and its result decoder handles declared errors as values.
 * @returns A typed read preserving the decoded result or a binding failure. Cancellation before
 * dispatch sends nothing. A rejected or interrupted read is unavailable and is never retried.
 */
export function bindOperation<I, O, Scope extends object>(selected: Selection, owner: Operation<I, O, Scope>) {
  const { id, major, parseIn, parseOut, invoke } = owner
  const initial = mismatch(selected, id, major)
  return async (input: I, context: Scope, signal?: AbortSignal): Promise<O | Failure> => {
    if (!context || typeof context !== 'object') return 'invalidInput'
    let request: I
    try {
      request = parseIn(input)
    } catch {
      return 'invalidInput'
    }
    const changed = initial ?? mismatch(selected, id, major) ?? mismatch(owner, id, major)
    if (changed) return changed
    if (signal?.aborted) return 'cancelledBeforeDispatch'
    let reply: unknown
    try {
      reply = await invoke(request, context, signal)
    } catch {
      return 'unavailable'
    }
    if (signal?.aborted) return 'unavailable'
    try {
      return parseOut(reply)
    } catch {
      return 'invalidReply'
    }
  }
}
