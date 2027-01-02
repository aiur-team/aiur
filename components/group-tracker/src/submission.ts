type Owner = { holder: string, generation: string } | null
type Lease = { holder: string, generation: string, expiresAtMs: number }
type Leases = { leases: Map<string, Lease> }
/** One thing that a survivor must keep. Its kind says which field of the ticket it belongs to, and no free text can claim another kind. */
type Row = { kind: 'context', key: string, text: string } | { kind: 'need' | 'consumer' | 'corrects', text: string }
type TransferStop = 'source changed' | 'source is owned' | 'survivor changed' | 'conflict'
/** The approved transfer: exactly these revisions, and this owner of the survivor. */
type Transfer = { source: { ref: string, revision: string }, survivor: { ref: string, revision: string, claim: Owner | 'unknown' } }
/** `done` is the revision at which the merged original was seen. */
type Content = { needs: readonly string[], consumer: string, corrects?: { ref: string, command: string, revision: string, done: string } }
type Effect = Readonly<{ repoId: string, workKey: string, holder: string, op: string, generation: string, scope: string, digest: string }>

/** One message for the owner of `owned`. `key` names it, `ref` is what it is about, `other` is the key of a second notice about the same change, and `earlier` has more such keys. */
type Notice = { project: string, key: string, to: string, generation: string, owned: string, ref: string, other?: string, earlier?: readonly string[] }
/** A changed step of an outcome. `change` is its name for `applied`. */
type Revised = { command: string, revision: string, change?: string }

/** One saved ticket. `applied` names each change that came with a key. A held ticket is never closed as a duplicate. */
export type IntakeTicket = {
  generation: string, revision: string, open: boolean, held?: boolean
  needs: string[], consumers: string[], applied: string[], corrects?: string, rows: { key: string, text: string }[]
  /** The last change of this ticket was a copy for this approved transfer. */
  copied?: { transfer: string, revision: string }
  /** Closed as a duplicate. Everything that it had is in the survivor. */
  closed?: { intent: CloseIntent, revision: string, survivor: string }
}

/** All records of one project that must change together. Claims belong to `work-claims`, and a ticket is claimed under its reference. */
export type IntakeState<C extends Leases = Leases> = {
  tickets: Map<string, IntakeTicket>
  /** The ticket that was made or extended under a request key. Kept when the ticket is Done. */
  keys: Map<string, string>
  effects: Map<string, Effect>
  /**
   * Messages for owners, one for each key. A host delivers them later and never needs to ask again whom they are for.
   * `settled` has every other key that this one message settles. Older records have only `also`, the first one. It is still written, because an older host reads nothing else.
   */
  notices: Map<string, { to: string, generation: string, ref: string, also?: string, settled?: string[] }>
  claims: C
}

/**
 * The storage of a tracker that can decide and save in one step. Run the decision once under a lock, save all of it
 * before returning, and roll back on a throw. A tracker with only separate calls cannot offer this, and must not pretend to.
 */
export interface IntakeStore<C extends Leases = Leases> {
  transact<T>(project: string, decide: (state: IntakeState<C>, now: {
    ms: number
    /** The current right of this caller in the project, and the grant that gives it. A renewed grant has another name. */
    access: 'publish' | 'history' | 'denied' | 'unknown'
    grant: string
    /** Current project permission to send this ticket reference to the recipient. Unknown withholds the notice. */
    canReceive(holder: string, ref: string): boolean | null
    /**
     * True only if the owners of attempts and pull requests confirm that this ticket has no attempt, launch, child,
     * pull request or unpublished edit. Read it in the same step. null if one of them cannot say.
     */
    idle(ref: string): boolean | null
    /**
     * True only if this is the last recorded answer of the Command. Read it in the same step. null if its owner cannot say.
     * A tracker that cannot see the Command in this step must answer null, and then no correction is saved.
     */
    recorded(command: string, revision: string): boolean | null
    /** A new number for a ticket or a revision, never used before. */
    next(): string
  }) => T): T
}

type Ticket = { scope: string, ref: string, generation: string, revision: string }
type Proof = Ticket & { id: string, kind: 'cancelled' }
type CloseIntent = Ticket & { holder: string, claimGeneration: string, key: string, proof: Proof }
type CloseRecord = Ticket & {
  atMs: number, conditional: boolean, target: string, held: boolean, accepted: null, unpublished: null, postLanding: 'unverified'
  grant: Ticket & { holder: string, claimGeneration: string, expiresAtMs: number, action: 'cancel' } | null
  evidence: { complete: boolean, closed: boolean, confirmedLaunch: boolean, attempt: 'none' | 'unknown', owner: 'self' | 'other', ready: boolean, automatic: boolean, granted: boolean,
    competingOffer: boolean, labels: [], steps: [], children: [], prs: [], proof: Proof | null }
  receipt?: { intent: CloseIntent, revision: string }
}

/** The owners of the claim, the fenced write and the closure. Pass the installed functions, with the same storage behind them. */
export type IntakeOwners<C extends Leases = Leases> = {
  /** `claim` of `work-claims/claim`, bound to the claims of this storage. */
  claim(request: { repoId: string, workKey: string, scopes: readonly string[], holder: string, op: string, expectedGeneration: string, ttlMs: number, action: 'acquire' | 'release' }): { generation: string } | 'lost' | 'conflict'
  /** `commitEffect` of `work-claims/commit`. */
  commit(effect: Effect, destination: { transactEffect(effect: Effect, decide: (transaction: { claims: C, nowMs: number, receipts: Map<string, Effect>, access: 'publish' | 'history' | 'denied' | 'unknown', write(): undefined }) => Outcome): Outcome }): Outcome
  /** `closeIfCurrent` of `group-tickets/close`. */
  close(intent: CloseIntent, tracker: { read(ticket: Ticket): CloseRecord | null, transact(ticket: Ticket, apply: (current: CloseRecord, nextRevision: string) => void): void }): { status: 'Done' | 'withheld' | 'uncertain' }
}
type Outcome = { id: string } | 'lost' | 'conflict' | 'unsupported' | 'uncertain'

type Now = Parameters<Parameters<IntakeStore['transact']>[1]>[1]

const live = (lease: Lease | undefined, ms: number) => lease && ms < lease.expiresAtMs ? lease : undefined
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** Everything that a survivor must keep of a ticket: its context, its needs, who waits for it, and what it corrects. */
const context = ({ rows, needs, consumers, corrects }: IntakeTicket): Row[] => [...rows.map(({ key, text }) => ({ kind: 'context' as const, key, text })),
  ...needs.map(text => ({ kind: 'need' as const, text })), ...consumers.map(text => ({ kind: 'consumer' as const, text })), ...(corrects === undefined ? [] : [{ kind: 'corrects' as const, text: corrects }])]
const identity = ({ source, survivor }: Transfer) => JSON.stringify(['context moved', source.ref, source.revision, survivor.ref, survivor.revision, survivor.claim])
/** Two rows with one name cannot both be kept. */
const name = (row: Row) => JSON.stringify([row.kind, row.kind === 'context' ? row.key : row.kind === 'corrects' ? '' : row.text])

/**
 * Bind request intake to one storage and one authenticated caller. Every write is made by the holder of the request key,
 * is saved together with that key, and is found by it later from any host, also after the ticket is Done.
 * A failed or refused call throws, because its outcome is not known here. Look the key up before trying again.
 * @param caller - The authenticated holder and the grant that the request started with. A later grant does not continue it.
 * @param ttlMs - How long a host that stops can keep other callers away from its request.
 */
export function intakeTracker<C extends Leases>(store: IntakeStore<C>, owners: IntakeOwners<C>, { id: caller, grant }: { id: string, grant: string }, ttlMs = 30_000) {
  const right = (now: { access: 'publish' | 'history' | 'denied' | 'unknown', grant: string }) => now.grant === grant ? now.access : 'denied'
  const owner = ({ claims }: IntakeState<C>, ref: string, ms: number): Owner => {
    const lease = live(claims.leases.get(ref), ms)
    return lease ? { holder: lease.holder, generation: lease.generation } : null
  }
  /** Read with the access of now. A missing ticket and a missing right look the same. */
  const look = <T>(project: string, select: (state: IntakeState<C>, ms: number) => T, writing = false) => store.transact(project, (state, now) => {
    const access = right(now)
    if (access !== 'publish' && (writing || access !== 'history')) throw new Error('not available')
    return structuredClone(select(state, now.ms))
  })
  const find = ({ tickets }: IntakeState<C>, ref: string) => {
    const ticket = tickets.get(ref)
    if (!ticket) throw new Error('not available')
    return ticket
  }

  /**
   * Why this change must not be saved now, read in the step of its write. A correction needs the merged original that was seen and the approved
   * answer of its Command. A change of an open ticket is refused only if its owner says that it is not current. An owner that cannot say leaves it as before.
   */
  const outdated = ({ tickets }: IntakeState<C>, now: Now, { corrects }: Content, revised?: Revised): 'stale' | 'unknown' | undefined => {
    if (!corrects) return revised && now.recorded(revised.command, revised.revision) === false ? 'stale' : undefined
    const original = tickets.get(corrects.ref)
    if (!original || original.open || original.closed || original.revision !== corrects.done) return 'stale'
    const recorded = now.recorded(corrects.command, corrects.revision)
    return recorded === true ? undefined : recorded === null && revised ? 'unknown' : 'stale'
  }

  /**
   * Hold one request while `step` runs. The same caller continues a claim that an earlier host left behind.
   * Requests have their own names, so this never continues or releases the claim of a worker on a ticket.
   */
  function holding<T>(project: string, name: string, step: (generation: string, workKey: string) => T): T | 'busy' {
    const workKey = JSON.stringify(['intake request', name])
    const { last, mine, at } = look(project, ({ claims }, ms) => {
      const lease = claims.leases.get(workKey), now = live(lease, ms)
      return { last: lease?.generation ?? '0', mine: now && now.holder === caller, at: ms }
    }, true)
    const request = { repoId: project, workKey, scopes: ['work ' + workKey], holder: caller, ttlMs }
    // A refusal is remembered under its name, too, so a later try needs another one.
    const op = JSON.stringify(['intake', workKey, caller, last, at])
    const grant = mine ? { generation: last } : owners.claim({ ...request, op, expectedGeneration: last, action: 'acquire' })
    if (typeof grant === 'string') return 'busy'
    const { generation } = grant, result = step(generation, workKey)
    owners.claim({ ...request, op: JSON.stringify(['intake done', workKey, caller, generation]), expectedGeneration: generation, action: 'release' })
    return result
  }

  /**
   * Save one change with its receipt while this caller holds the work key.
   * @param settled - The answer that needs no write any more, read in the same step. undefined continues.
   */
  function write<T>(project: string, name: string, change: unknown, settled: (state: IntakeState<C>, now: Now) => T | undefined, apply: (state: IntakeState<C>, next: () => string) => T): T | 'busy' {
    return holding(project, name, (generation, workKey) => {
      let answer: T | undefined, early: T | undefined
      const digest = JSON.stringify(change), op = JSON.stringify(['intake write', workKey, generation, digest])
      const outcome = owners.commit({ repoId: project, workKey, holder: caller, op, generation, scope: 'work ' + workKey, digest }, {
        transactEffect: (_, decide) => store.transact(project, (state, now) => {
          const { ms, next } = now, access = right(now)
          early = access === 'publish' ? settled(state, now) : undefined
          // Nothing is decided and nothing is saved.
          if (early !== undefined) return 'conflict'
          return decide({ claims: state.claims, nowMs: ms, receipts: state.effects, access, write() { answer = apply(state, next) } })
        }),
      })
      if (early !== undefined) return early
      // Only a committed receipt counts. A change that was prepared can still have failed to save.
      if (typeof outcome === 'string' || answer === undefined) throw new Error('not written')
      return answer
    })
  }

  /** The ticket that has the work of this one now. A closed duplicate names its survivor. */
  const lasting = ({ tickets }: IntakeState<C>, ref: string) => {
    for (let at = tickets.get(ref); at?.closed; at = tickets.get(ref)) ref = at.closed.survivor
    return ref
  }
  /** For each ticket the changes that were saved on the duplicates closed into it, the farthest one first. They are no changes of this ticket. An empty list says that there are none. */
  function duplicates({ tickets }: IntakeState<C>) {
    const into = new Map<string, { ref: string, applied: string[] }[]>()
    for (const [ref, { closed, applied }] of tickets) if (closed) into.set(closed.survivor, into.get(closed.survivor) ?? []).get(closed.survivor)!.push({ ref, applied })
    return (ref: string) => {
      const found = [...into.get(ref) ?? []]
      // Each duplicate can have duplicates of its own. The loop reads what it adds.
      for (const one of found) found.push(...into.get(one.ref) ?? [])
      const inherited = found.reverse().flatMap(({ ref, applied }) => applied.map(change => ({ ref, change })))
      return { inherited }
    }
  }

  function notify({ project, key, to, generation, owned, ref, other, earlier = [] }: Notice) {
    return store.transact(project, (state, now) => {
      if (right(now) !== 'publish') throw new Error('not available')
      /** A message under this key, or one that settled it. Two messages can have settled the same key, so each one is a candidate. */
      const find = (name: string, fits: (notice: { to: string, ref: string }) => boolean = () => true) => {
        for (const [saved, notice] of state.notices) if ((saved === name || notice.also === name || notice.settled?.includes(name)) && fits(notice)) return notice
      }
      // A caller without `other` can ask again for a key that another notice settled, for example after the ticket was moved.
      if (state.notices.has(key) || find(key)) return 'sent' as const
      if (!equal(owner(state, owned, now.ms), { holder: to, generation })) return 'stale' as const
      // A person who heard of a duplicate has heard of its survivor. `other` can be settled itself, and then the message that settled it counts.
      let sent: ReturnType<typeof find>
      for (const name of other === undefined ? earlier : [other, ...earlier]) sent ??= find(name, notice => notice.to === to && lasting(state, notice.ref) === lasting(state, ref))
      if (sent) {
        // Nothing that was settled before is lost, also if an older host has written its own key to `also`.
        sent.also ??= key
        sent.settled = [...new Set([...sent.settled ?? [], sent.also, key])]
        return 'sent' as const
      }
      if (now.canReceive(to, ref) !== true) return 'unavailable' as const
      state.notices.set(key, { to, generation, ref })
      return 'sent' as const
    })
  }

  return {
    async search(project: string) {
      return look(project, (state, ms) => {
        const from = duplicates(state)
        return { complete: true, tickets: [...state.tickets].filter(([, ticket]) => ticket.open).map(([ref, { revision, needs, consumers, applied, corrects }]) =>
          ({ project, ref, revision, needs, consumers, applied, ...from(ref), claim: owner(state, ref, ms), ...(corrects !== undefined && { corrects }) })) }
      })
    },
    async resolve(project: string, key: string) {
      return look(project, state => {
        const ref = state.keys.get(key)
        if (ref === undefined) return null
        const { open, needs, applied } = find(state, ref)
        return { ref, ...(!open && { done: { needs, applied, ...duplicates(state)(ref) } }) }
      })
    },
    async owner(project: string, ref: string) { return look(project, (state, ms) => { find(state, ref); return owner(state, ref, ms) }) },
    /** A duplicate that was closed has no finished work. */
    async finished(project: string, ref: string) { return look(project, (state, ms) => { const { open, closed, revision } = find(state, ref); return open || closed ? null : { claim: owner(state, ref, ms), revision } }) },

    async create(project: string, key: string, content: Content, revised?: Revised) {
      const { needs, consumer, corrects } = content, change = revised?.change
      const answer = write<{ kind: 'created' | 'exists', ref: string } | { kind: 'stale' | 'unknown' }>(project, key, ['create', needs, consumer, corrects ?? null, ...(change === undefined ? [] : [change])], (state, now) => {
        const ref = state.keys.get(key)
        if (ref !== undefined) return { kind: 'exists', ref }
        const kind = outdated(state, now, content, revised)
        return kind && { kind }
      }, ({ tickets, keys }, next) => {
        const ref = 'T' + next()
        tickets.set(ref, { generation: 'g' + next(), revision: 'r' + next(), open: true, needs: [...needs], consumers: [consumer], applied: change === undefined ? [] : [change], ...(corrects && { corrects: corrects.ref }), rows: [] })
        keys.set(key, ref)
        return { kind: 'created', ref }
      })
      return answer === 'busy' ? { kind: answer } as const : answer
    },
    async extend({ project, ref, expectedRevision, claim }: { project: string, ref: string, expectedRevision: string, claim: Owner | 'unknown' }, change: string, content: Content, key: string, revised?: Revised) {
      const { needs, consumer } = content
      return write<'extended' | 'stale' | 'unknown'>(project, key, ['extend', ref, expectedRevision, change], (state, now) => {
        const ticket = find(state, ref), kept = state.keys.get(key)
        // The first ticket of a request keeps it. The caller must look the key up again.
        if (kept !== undefined && kept !== ref) return 'stale'
        if (kept === ref && ticket.applied.includes(change)) return 'extended'
        if (!ticket.open || ticket.revision !== expectedRevision || !equal(owner(state, ref, now.ms), claim)) return 'stale'
        return outdated(state, now, content, revised)
      }, (state, next) => {
        const ticket = find(state, ref)
        Object.assign(ticket, { revision: 'r' + next(), needs: [...new Set([...ticket.needs, ...needs])], consumers: [...new Set([...ticket.consumers, consumer])], applied: [...ticket.applied, change] })
        state.keys.set(key, ref)
        return 'extended'
      })
    },

    /**
     * Save one message for the owner of `owned`, once for each key. The right of the sender and the claim of the receiver are read
     * in the same step as the recipient's access. Only an ownership change calls for another lookup. With `other` or `earlier` it decides like `tellOnce`.
     */
    async tell(message: Notice) { return notify(message) },
    /** The same, but a person who got the notice `other`, or one of `earlier`, about this ticket hears nothing more. That notice then settles this key for good. */
    async tellOnce(message: Notice & { other: string }) { return notify(message) },

    /** The context side of one project, for a confirmed duplicate. */
    shelf(project: string) {
      const page = (state: IntakeState<C>, ref: string, ms: number) => { const ticket = find(state, ref); return { revision: ticket.revision, state: ticket.open ? 'open' as const : 'closed' as const, claim: owner(state, ref, ms), rows: context(ticket), ...(ticket.closed && { survivor: ticket.closed.survivor }) } }
      return {
        async read(ref: string) { return look(project, (state, ms) => page(state, ref, ms)) },
        /** Save one row of the source. Both tickets must be as approved, except for the rows that this transfer copied before. */
        async copy(transfer: Transfer, row: Row) {
          const { source, survivor } = transfer
          const answer = write<'saved' | TransferStop>(project, JSON.stringify(['context', survivor.ref, name(row)]), [identity(transfer), row], (state, now) => {
            const stop = transferStop(state, now, transfer)
            if (stop) return stop
            if (!context(find(state, source.ref)).some(other => equal(other, row))) return 'source changed'
            return context(find(state, survivor.ref)).some(other => equal(other, row)) ? 'saved' : undefined
          }, (state, next) => {
            const ticket = find(state, survivor.ref)
            if (row.kind === 'context') ticket.rows.push({ key: row.key, text: row.text })
            else if (row.kind === 'need') ticket.needs.push(row.text)
            else if (row.kind === 'consumer') ticket.consumers.push(row.text)
            else ticket.corrects = row.text
            ticket.revision = 'r' + next()
            ticket.copied = { transfer: identity(transfer), revision: ticket.revision }
            return 'saved'
          })
          if (answer === 'busy') throw new Error('not written')
          return answer
        },
        async close(transfer: Transfer) {
          return closeDuplicate(project, transfer)
        },
      }
    },
  }

  /** The survivor is open, has the approved owner, and nothing but copies of this transfer changed it. */
  function approved(state: IntakeState<C>, transfer: Transfer, ms: number) {
    const { ref, revision, claim } = transfer.survivor, ticket = find(state, ref)
    return ticket.open && equal(owner(state, ref, ms), claim) &&
      (ticket.revision === revision || equal(ticket.copied, { transfer: identity(transfer), revision: ticket.revision }))
  }

  /** Approval covers every row. A conflict on the last one must stop even the first edit. */
  function transferStop(state: IntakeState<C>, now: Now, transfer: Transfer): TransferStop | undefined {
    const { source, survivor } = transfer
    if (source.ref === survivor.ref) return 'conflict'
    const from = find(state, source.ref)
    if (!from.open || from.held || from.revision !== source.revision) return 'source changed'
    if (owner(state, source.ref, now.ms) || now.idle(source.ref) !== true) return 'source is owned'
    if (!approved(state, transfer, now.ms)) return 'survivor changed'
    const seen = new Map<string, string>()
    for (const row of [...context(from), ...context(find(state, survivor.ref))]) {
      const key = name(row)
      if (seen.has(key) && seen.get(key) !== row.text) return 'conflict'
      seen.set(key, row.text)
    }
  }

  /**
   * The proof exists only while both tickets are as approved, the survivor has all of the source, and nobody works on the source.
   * The claim of this closure is one on the request. A worker's claim is never used or released, also not one of this caller.
   */
  function closeDuplicate(project: string, transfer: Transfer): 'closed' | TransferStop {
    const { source, survivor } = transfer
    // A ticket cannot take over from itself. This would close the only open one.
    if (source.ref === survivor.ref) throw new Error('same ticket')
    const changed = (state: IntakeState<C>, now: Now): TransferStop | undefined => {
      const stop = transferStop(state, now, transfer)
      if (stop) return stop
      const from = context(find(state, source.ref)), to = context(find(state, survivor.ref))
      return from.every(row => to.some(other => equal(row, other))) ? undefined : 'survivor changed'
    }
    const id = identity(transfer)
    const answer = holding<'closed' | TransferStop>(project, 'close ' + source.ref, (claimGeneration, workKey) => {
      const record = (state: IntakeState<C>, now: Now): CloseRecord => {
        const { ms } = now, idle = now.idle(source.ref) === true
        const { generation, revision, open, held = false, closed } = find(state, source.ref), ticket = { scope: project, ref: source.ref, generation, revision }
        const lease = live(state.claims.leases.get(workKey), ms), mine = lease?.holder === caller && lease.generation === claimGeneration
        return { ...ticket, atMs: ms, conditional: true, target: survivor.ref, held, accepted: null, unpublished: null, postLanding: 'unverified',
          grant: mine ? { ...ticket, holder: caller, claimGeneration, expiresAtMs: lease.expiresAtMs, action: 'cancel' } : null,
          evidence: { complete: !!closed || idle, closed: !open, confirmedLaunch: false, attempt: closed || idle ? 'none' : 'unknown', owner: mine ? 'self' : 'other', ready: false, automatic: false, granted: right(now) === 'publish', competingOffer: false, labels: [], steps: [], children: [], prs: [],
            proof: closed ? closed.intent.proof : changed(state, now) ? null : { ...ticket, id, kind: 'cancelled' } },
          ...(closed && { receipt: { intent: closed.intent, revision: closed.revision } }) }
      }
      const ticket = { scope: project, ref: source.ref, generation: look(project, state => find(state, source.ref).generation), revision: source.revision }
      const { status } = owners.close({ ...ticket, holder: caller, claimGeneration, key: id, proof: { ...ticket, id, kind: 'cancelled' } }, {
        read: () => store.transact(project, (state, now) => right(now) === 'publish' ? structuredClone(record(state, now)) : null),
        transact: (_, apply) => {
          store.transact(project, (state, now) => {
            if (right(now) !== 'publish') return
            const current = structuredClone(record(state, now)), before = find(state, source.ref)
            apply(current, 'r' + now.next())
            if (!before.open || !current.evidence.closed || !current.receipt) return
            Object.assign(before, { open: false, revision: current.revision, closed: { ...current.receipt, survivor: survivor.ref } })
            // Whoever sends one of its requests again must find the survivor.
            for (const [key, ref] of state.keys) if (ref === source.ref) state.keys.set(key, survivor.ref)
          })
        },
      })
      if (status === 'Done') return 'closed'
      const why = store.transact(project, (state, now) => right(now) !== 'publish' || find(state, source.ref).closed?.intent.key === id ? undefined : changed(state, now))
      if (!why) throw new Error('not closed')
      return why
    })
    if (answer === 'busy') throw new Error('not closed')
    return answer
  }
}
