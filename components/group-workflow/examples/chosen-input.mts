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
/** The next writer. Both calls may fail or lose the reply. find never starts work. */
export type Writer = {
  take(order: Order, path: string): Promise<Receipt>
  find(key: string): Promise<Receipt | undefined>
}
type Reason = 'decision' | 'no primary' | 'version' | 'grant' | 'bytes' | 'changed' | 'unresolved' | 'unavailable'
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
    const design = designs.find(({ option }) => option === primary)
    if (!design || evidenceOf(designs) !== card.evidenceHash) return held('version')
    const grant = host.grant(design)
    if (!grant) return held('grant')
    const { served, path } = host.locate(design)
    // Equal bytes from another account or version are still another file.
    if (!isDeepStrictEqual(fields(served), fields(design))) return held('version')
    const file = readFileSync(path)
    if (file.length !== design.bytes || hash(file) !== design.digest) return held('bytes')
    return { kind: 'chosen' as const, order: { ...gate, request_id, revision, command_id, design: { ...design } }, grant, path }
  } catch { return held('unavailable') }
}

/**
 * Hand the chosen design to the next writer once, or find the receipt of an earlier handoff.
 * @param db - The host's own file. Each handoff is saved here before the writer is called.
 * @returns consumed only with the writer's own receipt. A lost reply stays unresolved and is never sent again.
 */
export async function handOver(gate: Gate, host: Host, writer: Writer, db: DatabaseSync) {
  const first = choose(gate, host)
  if (first.kind === 'held') return first
  const { order, path } = first, key = keyOf(order)
  const scope = JSON.stringify([order.project, order.run, order.step])
  // The index permits one open handoff for a step, across rounds and hosts.
  db.exec(`CREATE TABLE IF NOT EXISTS handoffs (key TEXT PRIMARY KEY, scope TEXT NOT NULL, intent TEXT NOT NULL, receipt TEXT) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS one_open ON handoffs (scope) WHERE receipt IS NULL`)
  const open = db.prepare('SELECT key FROM handoffs WHERE scope=? AND receipt IS NULL').get(scope)
  if (open) {
    const earlier = String(open.key)
    if (!await settle(db, earlier, () => writer.find(earlier))) return held('unresolved')
  }

  // Nothing waits between this second check and the call.
  const now = choose(gate, host)
  if (now.kind === 'held') return now
  if (!isDeepStrictEqual(now, first)) return held('changed')
  const saved = db.prepare('SELECT receipt FROM handoffs WHERE key=? AND receipt IS NOT NULL').get(key)
  if (saved) return outcome(order, JSON.parse(String(saved.receipt)))
  const { changes } = db.prepare('INSERT OR IGNORE INTO handoffs VALUES (?, ?, ?, NULL)').run(key, scope, JSON.stringify(order))
  if (changes !== 1) return held('unresolved')
  const receipt = await settle(db, key, () => writer.take(order, path))
  return receipt ? outcome(order, receipt) : held('unresolved')
}

const outcome = (order: Order, receipt: Receipt) =>
  receipt.output === undefined ? held('bytes') : { kind: 'consumed' as const, order, receipt }

// Save only an answer that fits the saved order. Anything else leaves the handoff open.
async function settle(db: DatabaseSync, key: string, ask: () => Promise<Receipt | undefined>) {
  try {
    const receipt = await ask()
    const { design } = JSON.parse(String(db.prepare('SELECT intent FROM handoffs WHERE key=?').get(key)!.intent)) as Order
    if (receipt?.key !== key) return
    const same = receipt.digest === design.digest && receipt.bytes === design.bytes
    if (same !== (typeof receipt.output === 'string')) return
    db.prepare('UPDATE handoffs SET receipt=? WHERE key=?').run(JSON.stringify(receipt), key)
    return receipt
  } catch { return }
}

/**
 * The writer's side. Open the file, measure it and work on those bytes. The same order returns its first receipt.
 * @param db - The writer's own file. The output is saved together with the receipt.
 * @param build - Must have no outside effect. A crash before the commit would repeat it.
 */
export function consume(db: DatabaseSync, order: Order, path: string, build: (file: Buffer) => string): Receipt {
  const key = keyOf(order)
  db.exec('CREATE TABLE IF NOT EXISTS receipts (key TEXT PRIMARY KEY, receipt TEXT NOT NULL) STRICT; BEGIN IMMEDIATE')
  try {
    const earlier = findReceipt(db, key)
    if (earlier) return earlier
    const file = readFileSync(path), digest = hash(file)
    const same = digest === order.design.digest && file.length === order.design.bytes
    const receipt = { key, digest, bytes: file.length, ...(same && { output: build(file) }) }
    db.prepare('INSERT INTO receipts VALUES (?, ?)').run(key, JSON.stringify(receipt))
    db.exec('COMMIT')
    return receipt
  } finally { if (db.isTransaction) db.exec('ROLLBACK') }
}

/** Look up a receipt without opening a design. */
export function findReceipt(db: DatabaseSync, key: string): Receipt | undefined {
  const row = db.prepare('SELECT receipt FROM receipts WHERE key=?').get(key)
  return row && JSON.parse(String(row.receipt))
}
