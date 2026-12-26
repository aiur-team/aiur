// Every offer gets the next position, including one that is dropped. Save the
// position with the bytes, so a missing number shows the loss in the log too.
export type Sample = { position: number, bytes: Uint8Array }
// Resolve once the sample is safely stored. The same sample can come again.
export type Sink = (sample: Sample) => Promise<unknown>

type State = {
  limit: number, sink: Sink | null, waiting: Sample[], used: number, writing: boolean
  offered: number, dropped: number, flushed: number
}
export type Capture = Readonly<Pick<State, 'offered' | 'dropped' | 'flushed'>>

const states = new WeakMap<Capture, State>()

// `limit` is the most bytes queued at once. The sink works on its own copy of
// one sample, so up to that much more is in use during a write. Pass a null sink to turn capture off.
// `flushed` is the last position up to which every accepted sample is stored.
export function openCapture(limit: number, sink: Sink | null): Capture {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new TypeError('invalid limit')
  const state: State = { limit, sink, waiting: [], used: 0, writing: false, offered: 0, dropped: 0, flushed: 0 }
  const capture = Object.freeze({
    get offered() { return state.offered }, get dropped() { return state.dropped }, get flushed() { return state.flushed },
  })
  states.set(capture, state)
  return capture
}

// Read the real length. An object can override its own.
const real = (bytes: Uint8Array) => Number(Reflect.get(Object.getPrototypeOf(Uint8Array.prototype), 'length', bytes))

// An empty sample still takes room, or any number of them would fit.
const size = (sample: Sample) => Math.max(1, sample.bytes.length)

function write(state: State) {
  const sample = state.waiting[0]
  if (state.writing || !sample) return
  state.writing = true
  // Start the sink after the worker has its answer. Its errors stay here, and
  // it may change or transfer its copy without touching the queue.
  Promise.resolve().then(() => state.sink!({ position: sample.position, bytes: new Uint8Array(sample.bytes) })).then(() => {
    state.waiting.shift()
    state.used -= size(sample)
    state.flushed = sample.position
    state.writing = false
    write(state)
    // Keep a failed sample first in line. The next offer tries again, so a
    // broken sink causes no timer and no loop.
  }, () => { state.writing = false })
}

// Returns at once and never throws because of the sink. 'accepted' means held
// in memory. Only `flushed` says it was stored.
export function offerSample(capture: Capture, bytes: Uint8Array):
  { status: 'accepted' | 'dropped', position: number } | { status: 'disabled' } {
  const state = states.get(capture)
  if (!state) throw new TypeError('unknown capture')
  if (!(bytes instanceof Uint8Array)) throw new TypeError('invalid sample')
  if (!state.sink) return { status: 'disabled' }

  const position = ++state.offered, room = state.limit - state.used
  let status: 'accepted' | 'dropped' = 'dropped'
  if (Math.max(1, real(bytes)) <= room) {
    // Copy it, because the worker may reuse its buffer.
    const sample = { position, bytes: new Uint8Array(bytes) }
    state.waiting.push(sample)
    state.used += size(sample)
    status = 'accepted'
  } else state.dropped++
  write(state)
  return { status, position }
}
