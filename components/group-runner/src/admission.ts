import { DatabaseSync } from 'node:sqlite'

/** @internal The final refusal check must see an empty session without waiting after a grant. */
export function absentNow(saved: unknown) {
  return { result: saved === undefined }
}

/** @internal The host can adjust this setting between reads. */
export function busyTimeout(db: DatabaseSync) {
  const wait = db.prepare('PRAGMA busy_timeout')
  wait.setReturnArrays(false)
  return Number(wait.get()?.timeout)
}

/** @internal An open iterator can pin an older WAL snapshot even when isTransaction is false. */
export function readCommitted<T>(db: DatabaseSync, read: (reader: DatabaseSync) => T, timeout = 0): T {
  const path = db.location()
  if (!path) return read(db)
  const reader = new DatabaseSync(path, { readOnly: true, timeout })
  try { return read(reader) }
  finally { reader.close() }
}
