import { DatabaseSync } from 'node:sqlite'

/** @internal An open iterator can pin an older WAL snapshot even when isTransaction is false. */
export function readCommitted<T>(db: DatabaseSync, read: (reader: DatabaseSync) => T, timeout = 0): T {
  const path = db.location()
  if (!path) return read(db)
  const reader = new DatabaseSync(path, { readOnly: true, timeout })
  try { return read(reader) }
  finally { reader.close() }
}
