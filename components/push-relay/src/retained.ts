import type { DatabaseSync } from 'node:sqlite'
import type { PushReceipt, ReceiptReader } from './receipt.ts'

/**
 * Read the receipts that a V0 push relay keeps in its SQLite file. Give the result to `inspectPush`, which checks
 * age and row. This reads only, and it cannot reach a provider.
 * A handle that the provider reported as gone still belongs to its sender until the relay deletes it.
 * Otherwise nobody could see that answer.
 * @param db - The host's own read-only connection on the relay's machine. A short `timeout` is enough, because a
 * busy store is an answer too. Never share it with an open transaction.
 * @param owns - Whether the host now accepts this sender for this handle. The relay file names no senders.
 * @param now - The relay's clock in whole seconds. By default the clock of this machine.
 * @returns A reader that throws when the store is locked, closed or has another schema.
 */
export function retainedReceipts(
  db: DatabaseSync, owns: (caller: string, handle: string) => boolean, now = () => Math.floor(Date.now() / 1000),
): ReceiptReader {
  function rows(sql: string, ...values: string[]) {
    // Inside a transaction SQLite repeats an old state, or shows changes that may never be committed.
    if (db.isTransaction) throw Error('Receipts need a connection without an open transaction')
    const statement = db.prepare(sql)
    statement.setReturnArrays(false)
    statement.setReadBigInts(false)
    return statement.all(...values)
  }

  return {
    permits: (caller, handle) => owns(caller, handle) === true && rows('SELECT handle FROM handles WHERE handle=?', handle).length === 1,
    find(handle, key) {
      const found = rows(`SELECT handle, idempotency_key AS key, status, created_at AS sentAt, delivery
        FROM sends WHERE handle=? AND idempotency_key=?`, handle, key)
      if (found.length > 1) throw Error('The relay file has two receipts for one key')
      return found.length ? found[0] as PushReceipt : null
    },
    now,
  }
}
