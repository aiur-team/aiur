import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { encodeAdmission, sameBinding, storedText, validAdmission, validAttemptKey, type Admission } from './identity.ts'
import type { Binding, Provider } from './public-session.ts'
import type { Recovery } from './recovery.ts'
import { confirmedTurn, fingerprint, promptHash, startedId } from './codexHistory.ts'

/** Current operator attestation for one reserved, empty thread. promptDigest is SHA-256 of the exact UTF-8 text. */
export type CodexGrant = Admission & {
  binding: Binding, threadId: string, sessionId: string, cwd: string, modelProvider: string
  promptDigest: string, tools: readonly string[], callsPerTurn: number
  authorized: boolean, fresh: boolean, durable: boolean, exclusive: boolean, historyMode: 'legacy' | 'paginated'
  billing: 'subscription' | 'metered' | 'unknown', included: boolean, paidFallback: boolean
  /** Explicit approval of one test on this route and attempt. Omit it for ordinary work, which stays included only.
   * The reference is this admission's limitRef. Funding equals billing. Maximum is the approved credits, zero without any.
   * Runner checks that it is complete and current. It can neither authenticate it nor cap what one turn uses. */
  qualification?: {
    reference: string, expiresMs: number, funding: 'subscription' | 'metered', maximum: number, route: string, attempt: string
  }
}

/** Independent worker evidence. End time is Unix ms. Only observed artifact publication supplies the answer reference and digest. */
export type CodexObservation = Admission & {
  binding: Binding, threadId: string, turnId: string, exclusive: boolean, fromStart: boolean, nextCursor: string | null
  finishedMs?: number, exit?: number, answerRef?: string, outputDigest?: string
}

type Start = {
  threadId: string, clientUserMessageId: string, model: string, effort?: string
  input: [{ type: 'text', text: string, text_elements: [] }]
}

/** Trusted App Server connection for one standalone key. Omit grant and start on a reader. */
export type CodexHost = Pick<Recovery, 'reservations' | 'sessions' | 'access' | 'cancel'> & {
  key: string
  /** Current Unix time in ms. Defaults to Date.now. */
  now?(): number
  /** Check approved scope, effective settings, tool controls and remaining subscription allowance synchronously. */
  grant?(attempt: string): CodexGrant | undefined
  /** Recheck the grant and send once. Resolve with the raw native result, even if invalid.
   * Reject the promise only for a dispatched RPC whose response was lost. Throw synchronously before dispatch.
   */
  start?(method: 'turn/start', params: Start): Promise<unknown>
  /** Read the complete original thread inside the trusted host. Return the native result without the RPC envelope. */
  read(method: 'thread/read', params: { threadId: string, includeTurns: true }): Promise<unknown>
  /** Independently attest the original scope, history coverage and any worker exit or artifact publication. */
  observe(attempt: string): CodexObservation | undefined | Promise<CodexObservation | undefined>
}

// Without an approval only included use passes. An approved credit test is never relabeled as included.
function funded({ billing, included, paidFallback, qualification: test, limitRef, deadlineMs }: CodexGrant, binding: Binding) {
  if (paidFallback !== false) return false
  if (test === undefined) return billing === 'subscription' && included === true
  const credits = test?.funding === 'metered'
  return !!test && (credits || test.funding === 'subscription') && billing === test.funding && included === !credits &&
    test.reference === limitRef && test.route === binding.route && test.attempt === binding.attempt &&
    Number.isSafeInteger(test.expiresMs) && test.expiresMs >= deadlineMs &&
    Number.isFinite(test.maximum) && (credits ? test.maximum > 0 : test.maximum === 0)
}

function authorized(grant: CodexGrant | undefined, binding: Binding): grant is CodexGrant {
  return !!grant && grant.authorized === true && grant.fresh === true && grant.exclusive === true &&
    grant.durable === true && grant.historyMode === 'legacy' &&
    funded(grant, binding) &&
    binding.generation === undefined && binding.funding === undefined && sameBinding(grant.binding, binding) &&
    validAdmission(grant) && [grant.threadId, grant.sessionId, grant.cwd, grant.modelProvider].every(validAttemptKey) &&
    /^[0-9a-f]{64}$/.test(grant.promptDigest) && Array.isArray(grant.tools) && grant.tools.every(storedText) &&
    Number.isSafeInteger(grant.callsPerTurn) && grant.callsPerTurn >= 0
}

const standalone = 'FROM attempts WHERE key=? AND attempt=? AND scope IS NULL'
const admission = standalone + ' AND binding=?'
const admitted = 'SELECT attempt ' + admission
const settled = 'FROM codex_turns WHERE turn IS NOT NULL AND attempt IN'

/**
 * Adapt the first turn on an exclusive, already prepared thread to openSession and recoverAttempt.
 * @param host - One trusted operator. Enforce the exact grant, controls and expiry at dispatch and during work.
 * @returns The provider deliberately leaves the turn uncertain, even on acknowledgment. Read the original
 * attempt with recovery. Never pass the trusted host, database or raw history to a status-only caller.
 */
export function codexTurn(host: CodexHost): { provider: Provider, recovery: Recovery } {
  const { key, reservations: db, sessions } = host
  const args = (grant: CodexGrant) => [key, grant.binding.attempt, encodeAdmission(grant)]
  const clock = () => host.now ? host.now() : Date.now()
  const access: Recovery['access'] = (...args) => typeof host.cancel === 'function' ? host.access(...args) : undefined
  let pinned: CodexGrant | undefined

  function current(binding: Binding) {
    if (!validAttemptKey(key) || typeof host.start !== 'function' || access(binding.attempt) !== 'result') return
    const grant = structuredClone(host.grant?.(binding.attempt))
    if (!authorized(grant, binding) || (pinned && !isDeepStrictEqual(pinned, grant))) return
    const now = clock()
    if (Number.isSafeInteger(now) && now >= 0 && now < grant.deadlineMs && access(binding.attempt) === 'result')
      return grant
  }

  function pending({ binding, threadId, deadlineMs }: CodexGrant | CodexObservation, mode: 'send' | 'read') {
    return sessions.transact(binding.attempt, saved => ({
      result: saved?.session === threadId && sameBinding(saved.binding, binding) && (mode === 'read' || !saved.retired) &&
        saved.turnOpen === true && saved.turns === 1 && saved.deadlineMs === deadlineMs,
    }))
  }

  // Commit the send right before the RPC. A lost reply or a lost caller never frees this slot.
  function claim(grant: CodexGrant) {
    if (db.isTransaction || !pending(grant, 'send')) return
    db.exec(`CREATE TABLE IF NOT EXISTS codex_turns (
      attempt TEXT PRIMARY KEY, thread TEXT UNIQUE NOT NULL, client TEXT UNIQUE NOT NULL,
      scope TEXT NOT NULL, issued INTEGER NOT NULL, turn TEXT
    ) STRICT`)
    const save = db.prepare(`INSERT INTO codex_turns (thread, client, scope, issued, attempt)
      SELECT ?, ?, ?, ?, attempt ${admission}
      ON CONFLICT DO NOTHING`)
    save.setReadBigInts(false)
    const client = randomUUID()
    const issued = clock()
    if (db.isTransaction || !Number.isSafeInteger(issued) || issued < 0 || issued >= grant.deadlineMs) return
    if (save.run(grant.threadId, client, fingerprint(grant), issued, ...args(grant)).changes === 1) return client
  }

  async function submit(grant: CodexGrant, prompt: string) {
    const { binding, threadId } = grant
    const client = claim(grant)
    // Both SQLite and the session store can wait. Failure after the claim still consumes the only send.
    if (!client || !pending(grant, 'send') || !current(binding) || !host.start || db.isTransaction) return
    const reply = host.start('turn/start', {
      threadId, clientUserMessageId: client, input: [{ type: 'text', text: prompt, text_elements: [] }],
      model: binding.model, ...(binding.effort !== undefined && { effort: binding.effort }),
    })
    // NULL stays unresolved, including a failed save. Only the transport's explicit loss signal records
    // an empty string. A synchronous throw or a validation error cannot take that rejection branch.
    const turn = await reply.then(startedId, () => '')
    if (turn === undefined || db.isTransaction) return
    db.prepare('UPDATE codex_turns SET turn=? WHERE attempt=? AND client=? AND turn IS NULL')
      .run(turn, binding.attempt, client)
  }

  const provider: Provider = {
    // turn/start confirms one direct prompt. Neither it nor thread/read attests separate instructions or a claim.
    unsupported: ['guides', 'generation', 'funding'],
    funding(binding) { return !!current(binding) },
    async open(binding) {
      const grant = current(binding)
      if (!grant || db.isTransaction || !db.prepare(admitted).get(...args(grant))) throw Error('Missing Codex admission')
      pinned = grant
      return grant.threadId
    },
    async find() { return null },
    async restrict(session, rules, binding) {
      if (!pinned || session !== pinned.threadId || !current(binding) ||
          !isDeepStrictEqual(rules.tools, pinned.tools) || rules.callsPerTurn !== pinned.callsPerTurn)
        throw Error('Codex grant unavailable')
      const { role, model, effort } = pinned.binding
      return { session, role, model, effort, revision: pinned.revision, tools: [...pinned.tools], callsPerTurn: pinned.callsPerTurn }
    },
    async deliver() { throw Error('Unsupported guide') },
    async receipts() { return [] },
    async turn(session, input, { binding }) {
      if (pinned && session === pinned.threadId && sameBinding(binding, pinned.binding) &&
          input.deadlineMs === pinned.deadlineMs && input.spendCap === pinned.limitRef &&
          storedText(input.prompt) && promptHash(input.prompt) === pinned.promptDigest)
        await submit(pinned, input.prompt).catch(() => {})
      // Provider.turn may return only a finished answer. An RPC acknowledgment cannot supply one.
      throw Error('Recover the original Codex turn')
    },
  }

  function latest(witness: CodexObservation) {
    // An open iterator can pin an old WAL snapshot even outside an explicit transaction.
    const path = db.location()
    const reader = path ? new DatabaseSync(path, { readOnly: true }) : db
    try {
      const read = reader.prepare(`SELECT thread, client, scope, issued, turn ${settled} (${admitted})`)
      read.setReadBigInts(false)
      read.setReturnArrays(false)
      return read.get(key, witness.binding.attempt, encodeAdmission(witness))
    } finally {
      if (reader !== db) reader.close()
    }
  }

  function original(binding: Binding, witness: CodexObservation) {
    if (db.isTransaction || !sameBinding(binding, witness.binding) ||
        !validAdmission(witness) || !validAttemptKey(witness.turnId) || !validAttemptKey(witness.threadId) ||
        witness.exclusive !== true || witness.fromStart !== true || witness.nextCursor !== null || !pending(witness, 'read')) return
    const row = latest(witness)
    if (!row || row.thread !== witness.threadId || (row.turn !== '' && row.turn !== witness.turnId)) return
    const { client, scope, issued } = row
    if (typeof client === 'string' && validAttemptKey(client) && storedText(scope) && typeof issued === 'number' &&
        Number.isSafeInteger(issued) && issued >= 0 && issued < witness.deadlineMs) return { client, scope, issued }
  }

  const recovery: Recovery = {
    reservations: db, sessions, access,
    get cancel() { return typeof host.cancel === 'function' ? host.cancel.bind(host) : host.cancel },
    async lookup(binding, _, level) {
      const { attempt } = binding
      const allowed = () => access(attempt) === level
      if ((level !== 'status' && level !== 'result') || !validAttemptKey(key) || db.isTransaction || !allowed()) return
      const claim = db.prepare(`SELECT 1 ${settled} (SELECT attempt ${standalone})`)
      if (!claim.get(key, attempt) || !allowed()) return
      const witness = structuredClone(await host.observe(attempt))
      if (!witness || !allowed()) return
      const saved = original(binding, witness)
      if (!saved || !allowed()) return
      const history = await host.read('thread/read', { threadId: witness.threadId, includeTurns: true })
      if (!allowed() || !isDeepStrictEqual(original(binding, witness), saved)) return
      return confirmedTurn(history, saved, witness, level === 'result')
    },
  }
  return { provider, recovery }
}
