// Follows packages/aiur-ticket-detail/src/controller.mjs of Aiur V0 at be8676b3 (MIT, Aiur contributors): one request at a time, checked by identity.
import { projectDetail, type Detail, type Sources, type TicketKey } from './detail.ts'

type Failure = { status: 'denied' | 'missing' | 'stale' | 'unavailable' }
/** One message or event of the ticket's past. attempt is null when it belongs to no attempt. */
export type Entry = { id: string, attempt: string | null, atMs: number | null, text: string }
/** The newest entries of one history source, oldest first. cursor asks for what came before them. gap says that something is missing. */
export type History = { entries: readonly Entry[], cursor: string | null, gap: boolean }
/** The held evidence of one opening of one ticket. Its owner raises revision with every change. */
export type Snapshot = { status: 'read', key: TicketKey, revision: number, sources: Sources, history: Readonly<Record<string, History>> }
/** Entries before one cursor. asked repeats that cursor. revision is the one that the page was made from. */
export type Page = History & { status: 'read', key: TicketKey, source: string, asked: string, revision: number }
/** A newer revision exists, access has ended, or the stream has stopped. */
export type Notice = { status: 'changed', key: TicketKey, revision: number } | { status: 'denied' | 'lost' }

/**
 * What the host gives to one viewer. Both reads return evidence that is already held, and a miss is `unavailable`.
 * They must not ask the tracker, wait for a budget or repair anything, because opening a ticket costs nothing.
 */
export type DetailReader = {
  read(key: TicketKey, signal: AbortSignal): Promise<Snapshot | Failure>
  earlier(key: TicketKey, source: string, cursor: string, signal: AbortSignal): Promise<Page | Failure>
  /** Returns the function that ends it. */
  subscribe?(key: TicketKey, notice: (event: Notice) => void): () => void
}

/**
 * closed and denied have no evidence. ready has the newest known evidence. With every other status the evidence is absent
 * or older, so offer no action. live says whether changes are announced.
 */
export type DetailState = {
  key: TicketKey | null, status: 'closed' | 'loading' | 'ready' | Failure['status'], live: boolean
  revision: number | null, history: Record<string, History>
}

const names = ['project', 'repository', 'ticket', 'generation'] as const
const copyKey = ({ project, repository, ticket, generation }: TicketKey): TicketKey => ({ project, repository, ticket, generation })
const sameKey = (a: TicketKey, b: TicketKey) => names.every(name => a[name] === b[name])
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0
const failure = (status: string): Failure['status'] => status === 'denied' || status === 'missing' || status === 'stale' ? status : 'unavailable'

/** A checked copy, or an error for a damaged answer. */
function copyHistory({ entries, cursor, gap }: History): History {
  const copied = entries.map(({ id, attempt, atMs, text: said }): Entry => {
    if (!text(id) || typeof said !== 'string') throw Error('damaged entry')
    return { id, attempt: text(attempt) ? attempt : null, atMs: count(atMs) ? atMs : null, text: said }
  })
  if (cursor !== null && !text(cursor)) throw Error('damaged cursor')
  // Anything but a clear "no gap" is a gap.
  return { entries: copied, cursor, gap: gap !== false }
}

/** The controller of one ticket view. */
export type TicketDetailController = {
  /** A copy of what is known now. */
  readonly state: DetailState
  /** The sections at this time. Ask again when time passes, because a claim can run out without any change. */
  detail(atMs: number): Detail | null
  /** Show another ticket, or the same one from the start. Returns false for a key without a full identity. */
  open(key: TicketKey): boolean
  /** Replace a lost stream and read once, because changes can be missing. The evidence stays, with its age. */
  reconnect(): boolean
  /** Load what came before in one source. Returns true only when the page belongs here and was added. */
  loadEarlier(source: string): Promise<boolean>
  /** Forget the ticket. Answers that are still on their way change nothing. */
  close(): void
}

class Controller implements TicketDetailController {
  #reader: DetailReader
  #changed: ((state: DetailState) => void) | undefined
  /** Each opening has its own object, so a late callback finds that its opening is over. */
  #key: TicketKey | null = null
  #status: DetailState['status'] = 'closed'
  #snapshot: Pick<Snapshot, 'revision' | 'sources'> | null = null
  #history = new Map<string, History & { failed?: boolean }>()
  #pages = new Map<string, AbortController>()
  #request: AbortController | null = null
  /** The highest announced revision. */
  #wanted = 0
  #stream: { stop?(): void } | null = null

  constructor(reader: DetailReader, changed?: (state: DetailState) => void) {
    this.#reader = reader
    this.#changed = changed
  }

  get state(): DetailState {
    const history = [...this.#history].map(([source, { entries, cursor, gap, failed }]) =>
      [source, { entries: entries.map(entry => ({ ...entry })), cursor, gap: gap || !!failed }] as const)
    return { key: this.#key && copyKey(this.#key), status: this.#status, live: !!this.#stream,
      revision: this.#snapshot?.revision ?? null, history: Object.fromEntries(history) }
  }

  detail(atMs: number) {
    const shown = this.#key && this.#snapshot && projectDetail(this.#key, atMs, this.#snapshot.sources)
    return shown === 'invalid' ? null : shown
  }

  open(key: TicketKey) {
    if (!names.every(name => text(key[name]))) return false
    this.#end('loading')
    this.#key = copyKey(key)
    this.#connect()
    return true
  }

  reconnect() {
    if (!this.#key || this.#status === 'denied') return false
    this.#disconnect()
    this.#stop()
    this.#connect()
    return true
  }

  close() {
    if (this.#status === 'closed') return
    this.#end('closed')
    this.#key = null
    this.#tell()
  }

  async loadEarlier(source: string): Promise<boolean> {
    const known = this.#history.get(source), key = this.#key
    if (this.#status !== 'ready' || !key || !known?.cursor || this.#pages.has(source)) return false
    const { cursor } = known, request = new AbortController(), revision = this.#snapshot!.revision
    this.#pages.set(source, request)
    let page: Page | Failure
    try { page = await this.#reader.earlier(copyKey(key), source, cursor, request.signal) } catch { page = { status: 'unavailable' } }
    if (this.#pages.get(source) !== request) return false
    this.#pages.delete(source)
    if (page?.status === 'denied') { this.#deny(); return false }
    let next: History | undefined
    try {
      if (page.status === 'read' && sameKey(page.key, key) && page.source === source && page.asked === cursor && count(page.revision) && page.revision <= revision) next = copyHistory(page)
    } catch { /* A damaged page is a gap. */ }
    const added = !!next && !next.gap && next.cursor !== cursor
    if (added) {
      const seen = new Set(known.entries.map(({ id }) => id))
      this.#history.set(source, { entries: [...next!.entries.filter(({ id }) => !seen.has(id)), ...known.entries], cursor: next!.cursor, gap: known.gap })
    } else this.#history.set(source, { ...known, failed: true })
    this.#tell()
    return added
  }

  #tell() { this.#changed?.(this.state) }

  #disconnect() {
    const stream = this.#stream
    this.#stream = null
    try { stream?.stop?.() } catch { /* It is not listened to any more. */ }
  }

  /** End the visit and drop everything that it showed. */
  #end(status: DetailState['status']) {
    this.#disconnect()
    this.#dropPages()
    this.#snapshot = null
    this.#history.clear()
    this.#stop()
    this.#wanted = 0
    this.#status = status
  }

  #stop() {
    const request = this.#request
    this.#request = null
    request?.abort()
  }

  #dropPages() {
    const pages = [...this.#pages.values()]
    this.#pages.clear()
    for (const page of pages) page.abort()
  }

  #deny() {
    this.#end('denied')
    this.#tell()
  }

  #connect() {
    const key = this.#key!, stream: { stop?(): void } = {}
    // Listen first, so no change falls between the read and the stream.
    if (this.#reader.subscribe) {
      this.#stream = stream
      try {
        const stop = this.#reader.subscribe(copyKey(key), event => { if (this.#stream === stream) this.#notice(event) })
        if (this.#stream === stream) stream.stop = stop
        else stop()
      } catch { if (this.#stream === stream) this.#stream = null }
    }
    if (this.#key === key && this.#status !== 'denied') void this.#read()
  }

  #notice(event: Notice) {
    if (event.status === 'denied') return this.#deny()
    if (event.status !== 'changed') {
      this.#disconnect()
      return this.#tell()
    }
    if (!sameKey(event.key, this.#key!) || !count(event.revision) || event.revision <= Math.max(this.#wanted, this.#snapshot?.revision ?? 0)) return
    this.#wanted = event.revision
    void this.#read()
  }

  /** Read once. While a read runs, announcements only raise the wanted revision, so a burst costs one more read at most. */
  async #read() {
    if (this.#request) return
    const request = this.#request = new AbortController(), key = this.#key!, asked = this.#wanted
    this.#status = 'loading'
    this.#tell()
    // The host can open another ticket at any call above or below.
    if (this.#request !== request) return
    let answer: Snapshot | Failure
    try { answer = await this.#reader.read(copyKey(key), request.signal) } catch { answer = { status: 'unavailable' } }
    if (this.#request !== request) return
    this.#request = null
    if (answer?.status === 'denied') return this.#deny()
    this.#status = answer?.status === 'read' ? this.#keep(answer, key) : failure(answer?.status)
    // A ticket that is gone has no older evidence to show.
    if (this.#status === 'missing') {
      this.#snapshot = null
      this.#dropPages()
      this.#history.clear()
    }
    if ((this.#snapshot?.revision ?? -1) < this.#wanted) {
      // Something newer was announced during this read. If it was announced before, this answer is all there is, so do not try again.
      if (asked < this.#wanted) return void this.#read()
      if (this.#status === 'ready') this.#status = 'stale'
    }
    this.#tell()
  }

  /** Another ticket, another opening or an older revision never replaces what is shown. */
  #keep(answer: Snapshot, key: TicketKey) {
    try {
      const { revision } = answer, before = this.#snapshot?.revision
      if (!answer.sources || typeof answer.sources !== 'object') return 'unavailable' as const
      if (!sameKey(answer.key, key) || !count(revision) || (before !== undefined && revision < before)) return 'stale' as const
      const history = Object.entries(answer.history).map(([source, rows]) => [source, copyHistory(rows)] as const), sources = structuredClone(answer.sources)
      this.#snapshot = { revision, sources }
      // The same revision has the same past, so earlier pages stay. A new one can have changed or removed old entries.
      if (revision !== before) {
        this.#dropPages()
        this.#history = new Map(history)
      }
      return 'ready' as const
    } catch { return 'unavailable' as const }
  }
}

/**
 * Hold the evidence of one selected ticket. Only the newest request of the current selection can change it.
 * An earlier page extends its own source and never changes the revision. Nothing is tried again by itself.
 * @param reader - Held evidence for this viewer. The host has already checked access.
 * @param changed - Called with each new state. It may open or close a ticket itself.
 */
export function createTicketDetailController(reader: DetailReader, changed?: (state: DetailState) => void): TicketDetailController {
  return new Controller(reader, changed)
}
