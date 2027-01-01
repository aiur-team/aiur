import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { request } from '../../request/request-service/open.ts'
import { readGateReview, type Gate, type GateReader } from '../review.ts'

/** One design as its source approved it. The option ID belongs to one review round. */
export type Design = {
  option: string, service: string, accountRef: string, artifactId: string, version: string
  format: string, sourceRef: string, bytes: number, digest: string
}
/** What one handoff is about. Every field is part of its key. */
export type Order = Gate & { request_id: string, revision: number, command_id: string, design: Design }
/** The writer measures digest and bytes itself. No output means that it refused the file. */
export type Receipt = { key: string, digest: string, bytes: number, output?: string }
/** The writer promises never to work on this key. */
export type Refusal = { key: string, refused: true }
/** All reads are for one viewer and give the current answer. */
export type Host = {
  reader: GateReader
  /** The host's own records for one round, in the order used for evidenceHash. */
  designs(request_id: string, revision: number): readonly Design[]
  /** The grant that lets the next writer read this exact design now. */
  grant(design: Design): string | undefined
  /** The source's own record of the file that it serves for this design, and where the file is. */
  locate(design: Design): { served: Design, path: string }
}
/**
 * The next writer. Each call may fail or lose its reply. Any other answer than these is unclear and settles nothing.
 * none means that nothing is saved for the key. The order can still be on its way, so none proves no loss.
 * refuse saves that this key is never worked on, or returns the receipt if it is too late for that.
 */
export type Writer = {
  take(order: Order, path: string): Promise<Receipt | Refusal>
  find(key: string): Promise<Receipt | Refusal | 'none'>
  refuse(key: string): Promise<Receipt | Refusal>
}
/** ambiguous means that the approved round has different records for the primary. Only a newly approved round with one record can go on. */
type Reason = 'decision' | 'no primary' | 'version' | 'ambiguous' | 'grant' | 'bytes' | 'changed' | 'refused' | 'unresolved' | 'unavailable' | 'transaction'
type Held = { kind: 'held', reason: Reason }

const held = (reason: Reason): Held => ({ kind: 'held', reason })
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
const fields = (d: Design) =>
  [d.option, d.service, d.accountRef, d.artifactId, d.version, d.format, d.sourceRef, d.bytes, d.digest]

/** Use this as evidenceHash when the round opens. The answer then covers these exact records. */
export const evidenceOf = (designs: readonly Design[]) => hash(JSON.stringify(designs.map(fields)))

/** The same order always has the same key, also after a restart. */
export const keyOf = ({ project, run, definition, step, request_id, revision, command_id, design }: Order) =>
  hash(JSON.stringify([project, run, definition, step, request_id, revision, command_id, fields(design)]))

// Likes, labels and card order never select. Only the saved primary does.
function choose({ project, run, definition, step }: Gate, host: Host) {
  try {
    const gate = { project, run, definition, step }
    const shown = readGateReview(gate, host.reader)
    if (typeof shown === 'string' || shown.review.verdict !== 'approved') return held('decision')
    const { request_id, revision } = shown.review
    const card = request.read(host.reader.requests, request_id)
    if (typeof card === 'string' || card.revision !== revision || !card.reviewCommand) return held('decision')
    const { command_id, review: { primary } } = card.reviewCommand
    if (primary === undefined) return held('no primary')

    const designs = host.designs(request_id, revision)
    const [design, ...others] = designs.filter(({ option }) => option === primary)
    if (!design || evidenceOf(designs) !== card.evidenceHash) return held('version')
    // The creator approved an option, and the hash covers every record of it. Neither says which one of two is meant. A copy is the same file.
    if (others.some(other => !isDeepStrictEqual(fields(other), fields(design)))) return held('ambiguous')
    const grant = host.grant(design)
    if (!grant) return held('grant')
    return { kind: 'chosen' as const, order: { ...gate, request_id, revision, command_id, design: { ...design } }, grant }
  } catch { return held('unavailable') }
}

function inspect(design: Design, host: Host) {
  try {
    const { served, path } = host.locate(design)
    // Equal bytes from another account or version are still another file.
    if (!isDeepStrictEqual(fields(served), fields(design))) return held('version')
    const file = readFileSync(path)
    return file.length === design.bytes && hash(file) === design.digest ? { kind: 'file' as const, path } : held('bytes')
  } catch { return held('unavailable') }
}

/**
 * Hand the chosen design to the next writer, or find the receipt of an earlier handoff.
 * The host saves each handoff before it calls the writer. After none it sends the same order with the same key again.
 * That is safe because the writer works once for a key. A newer order waits until the writer has settled or refused the older one.
 * @param db - The host's own file. Nothing else may use this handle until the call ends, and no transaction may be open on it.
 * @returns consumed only with the writer's own receipt. The work was done once, perhaps in an earlier call. A saved receipt
 * needs the current decision and grant, but not the design file.
 */
export async function handOver(gate: Gate, host: Host, writer: Writer, db: DatabaseSync) {
  // Inside an outer transaction a rollback would forget a handoff that the writer already has.
  if (db.isTransaction) return held('transaction')
  const scope = JSON.stringify([gate.project, gate.run, gate.step])
  // The index permits one open handoff for a step, across rounds and hosts.
  db.exec(`CREATE TABLE IF NOT EXISTS handoffs (key TEXT PRIMARY KEY, scope TEXT NOT NULL, intent TEXT NOT NULL, answer TEXT) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS one_open ON handoffs (scope) WHERE answer IS NULL`)
  const open = () => db.prepare('SELECT key FROM handoffs WHERE scope=? AND answer IS NULL').get(scope)?.key as string | undefined
  // Read the open handoff first. Rounds only go forward, so a different choice read after it proves that it is out of date.
  const earlier = open(), first = choose(gate, host)
  if (first.kind === 'held') return first
  const { order } = first, key = keyOf(order)
  if (earlier !== undefined) {
    const answer = await settle(db, earlier, () => earlier === key ? writer.find(key) : writer.refuse(earlier))
    if (!answer) return held('unresolved')
  }

  const saved = db.prepare('SELECT answer FROM handoffs WHERE key=? AND answer IS NOT NULL').get(key)
  const file = saved ? undefined : inspect(order.design, host)
  // Read the decision and then the grant again, after the file. Two gaps stay: a decision that changes while this
  // grant is read, and any change after that. The writer measures the bytes again, but not the decision or the grant.
  const now = choose(gate, host)
  if (now.kind === 'held') return now
  if (!isDeepStrictEqual(now, first)) return held('changed')
  if (saved) return outcome(order, JSON.parse(String(saved.answer)))
  if (file?.kind !== 'file') return file!
  if (db.isTransaction) return held('transaction')
  db.prepare('INSERT OR IGNORE INTO handoffs VALUES (?, ?, ?, NULL)').run(key, scope, JSON.stringify(order))
  if (open() !== key) return held('unresolved')
  const answer = await settle(db, key, () => writer.take(order, file.path))
  return answer && answer !== 'none' ? outcome(order, answer) : held('unresolved')
}

const outcome = (order: Order, answer: Receipt | Refusal) => 'refused' in answer ? held('refused') :
  answer.output === undefined ? held('bytes') : { kind: 'consumed' as const, order, receipt: answer }

// Save only an answer that fits the saved order. Anything else leaves the handoff open.
async function settle(db: DatabaseSync, key: string, ask: () => Promise<Receipt | Refusal | 'none'>) {
  try {
    const answer = await ask()
    if (answer === 'none') return answer
    if (db.isTransaction || answer?.key !== key) return
    if (!('refused' in answer)) {
      const { design } = JSON.parse(String(db.prepare('SELECT intent FROM handoffs WHERE key=?').get(key)!.intent)) as Order
      const same = answer.digest === design.digest && answer.bytes === design.bytes
      if (same !== (typeof answer.output === 'string')) return
    } else if (answer.refused !== true) return
    db.prepare('UPDATE handoffs SET answer=? WHERE key=?').run(JSON.stringify(answer), key)
    return answer
  } catch { return }
}

const table = 'CREATE TABLE IF NOT EXISTS receipts (key TEXT PRIMARY KEY, receipt TEXT NOT NULL) STRICT'

// The first answer for a key stays, whether it is a receipt or a refusal.
function once<T extends Receipt | Refusal>(db: DatabaseSync, key: string, make: () => T) {
  db.exec(table + '; BEGIN IMMEDIATE')
  try {
    const earlier = findReceipt(db, key)
    if (earlier !== 'none') return earlier
    const answer = make()
    db.prepare('INSERT INTO receipts VALUES (?, ?)').run(key, JSON.stringify(answer))
    db.exec('COMMIT')
    return answer
  } finally { if (db.isTransaction) db.exec('ROLLBACK') }
}

/**
 * The writer's side. Open the file, measure it and work on those bytes. The same order returns its first answer.
 * @param db - The writer's own file. The output is saved together with the receipt.
 * @param build - Must have no outside effect. A crash before the commit would repeat it.
 */
export function consume(db: DatabaseSync, order: Order, path: string, build: (file: Buffer) => string) {
  const key = keyOf(order)
  return once(db, key, (): Receipt => {
    const file = readFileSync(path), digest = hash(file)
    const same = digest === order.design.digest && file.length === order.design.bytes
    return { key, digest, bytes: file.length, ...(same && { output: build(file) }) }
  })
}

/** Refuse an order that is no longer current. It can then arrive late without any effect. */
export const refuse = (db: DatabaseSync, key: string) => once(db, key, (): Refusal => ({ key, refused: true }))

/** Look up an answer without opening a design. A new file has none. */
export function findReceipt(db: DatabaseSync, key: string): Receipt | Refusal | 'none' {
  db.exec(table)
  const row = db.prepare('SELECT receipt FROM receipts WHERE key=?').get(key)
  return row ? JSON.parse(String(row.receipt)) : 'none'
}
