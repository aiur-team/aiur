type Provider = 'ElevenLabs' | 'Realtime'
type Purpose = 'transcribe' | 'speak' | 'quota' | 'converse'
type Offer = Readonly<{ provider: Provider, purpose: Purpose, model: string, voice?: string }>

/** One explicit host selection. Omit provider for ElevenLabs. Realtime is a host conversation port only. */
export type VoiceSelection = Readonly<{
  provider?: Provider
  accountRef?: string | null
  purpose: Purpose
  model?: string | null
  voice?: string
}>

/** A unique host session pinned to one capability and account reference. It carries no credentials. */
export type VoiceSession = Offer & Readonly<{ session: string, accountRef: string }>

type Input =
  | { purpose: 'speak', text: string }
  | { purpose: 'transcribe', audio: AsyncIterable<Uint8Array> }
  | { purpose: 'quota' }
  | { purpose: 'converse', input: AsyncIterable<Uint8Array | string> }

type Frames = AsyncIterable<unknown>
type Transport = (input: Input, signal: AbortSignal) => Frames

/** Trusted server capabilities. Issue a fresh session for each operation. Keep credentials in the host. */
export interface ProviderHost {
  readonly session: string
  readonly offers: readonly Offer[]
  /** Check current consent for the entire session locally. Revocation permanently retires its grant. */
  authorize(route: VoiceSession): 'allowed' | 'denied' | 'unconfigured'
  /**
   * Create an inert, scoped transport. Enforce consent at I/O and disable fallback and retries.
   * Settle pending reads on signal abort or consent loss, even when no more frames arrive.
   */
  open(route: VoiceSession): Transport
}

type Ports = {
  speak: {
    /** Request narration of this text using the bound voice. */
    speak(text: string, signal: AbortSignal): Frames
  }
  transcribe: {
    /** Forward authorized input chunks for transcription. */
    transcribe(audio: AsyncIterable<Uint8Array>, signal: AbortSignal): Frames
  }
  quota: {
    /** Request one explicit account observation. */
    read(signal: AbortSignal): Frames
  }
  converse: {
    /** Use only the selected conversation port for this exchange. */
    converse(input: AsyncIterable<Uint8Array | string>, signal: AbortSignal): Frames
  }
}

/** One cancellable operation. Raw frames are untrusted until the media or subscription reader validates them. */
export type VoiceBinding = VoiceSession & {
  [P in Purpose]: Readonly<{ purpose: P, port: Readonly<Ports[P]> }>
}[Purpose]

function present(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function grant(host: ProviderHost, route: VoiceSession) {
  try {
    return host.authorize(route)
  } catch {
    return 'denied'
  }
}

function bindStream(host: ProviderHost, route: VoiceSession, send: Transport): Transport {
  let started = false
  return async function* stream(input, signal) {
    if (started) throw new Error('Voice session already used')
    started = true
    let closed = false
    let failure = 'Voice transport failed'
    function check() {
      if (closed || signal.aborted) failure = 'Voice session cancelled'
      else if (grant(host, route) !== 'allowed') failure = 'Voice session denied'
      else return
      throw new Error(failure)
    }

    async function* guarded<T>(frames: AsyncIterable<T>) {
      check()
      for await (const frame of frames) {
        check()
        yield frame
        check()
      }
      check()
    }

    check()
    try {
      if (input.purpose === 'transcribe') input.audio = guarded(input.audio)
      if (input.purpose === 'converse') input.input = guarded(input.input)
      yield* guarded(send(input, signal))
    } catch {
      check()
      throw new Error(failure)
    } finally {
      closed = true
    }
  }
}

/**
 * Select one independently offered operation without sending content or polling quota.
 * @param host - Server-only catalog, grant check and scoped transport factory.
 * @returns A frozen single-use port or the reason no route opened. Consumption rechecks consent
 * before sending and delivering frames. A failed stream never retries or changes provider.
 */
export function bindElevenLabs(input: VoiceSelection, host: ProviderHost):
  VoiceBinding | 'denied' | 'unconfigured' | 'unsupported' {
  const { provider = 'ElevenLabs', accountRef, model, purpose, voice } = input
  if (!present(accountRef)) return 'unconfigured'
  if (!present(model) || (voice !== undefined && !present(voice))) return 'unsupported'
  const supported = provider === 'ElevenLabs'
    ? purpose === 'speak' || purpose === 'quota' || purpose === 'transcribe'
    : provider === 'Realtime' && purpose === 'converse'
  if (!supported || !host.offers.some(offer => offer.provider === provider && offer.model === model &&
      offer.purpose === purpose && offer.voice === voice)) return 'unsupported'

  const session = host.session
  if (!present(session)) return 'unconfigured'
  const route = Object.freeze({
    session, provider, accountRef, model, purpose, ...(voice === undefined ? {} : { voice }),
  })
  const permission = grant(host, route)
  if (permission !== 'allowed') return permission === 'unconfigured' ? 'unconfigured' : 'denied'

  let send: Transport
  try {
    const transport = host.open(route)
    if (typeof transport !== 'function') return 'unconfigured'
    send = bindStream(host, route, transport)
  } catch {
    return 'unconfigured'
  }

  switch (purpose) {
    case 'speak': {
      const port = Object.freeze({ speak: (text: string, signal: AbortSignal) => send({ purpose, text }, signal) })
      return Object.freeze({ ...route, purpose, port })
    }
    case 'transcribe': {
      const port = Object.freeze({
        transcribe: (audio: AsyncIterable<Uint8Array>, signal: AbortSignal) => send({ purpose, audio }, signal),
      })
      return Object.freeze({ ...route, purpose, port })
    }
    case 'quota': {
      const port = Object.freeze({ read: (signal: AbortSignal) => send({ purpose }, signal) })
      return Object.freeze({ ...route, purpose, port })
    }
    case 'converse': {
      const port = Object.freeze({
        converse: (input: AsyncIterable<Uint8Array | string>, signal: AbortSignal) => send({ purpose, input }, signal),
      })
      return Object.freeze({ ...route, purpose, port })
    }
  }
}
