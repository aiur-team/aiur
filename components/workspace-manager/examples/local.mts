import { appendFileSync, lstatSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { ManagedHost, ManagedRecord } from '../worktree.ts'

/** Require a host-owned private directory. Windows hosts provide the equivalent access controls. */
export function privateRoot(root: string) {
  const directory = lstatSync(root)
  if (!directory.isDirectory() || realpathSync.native(root) !== root ||
      (process.platform !== 'win32' && ((directory.mode & 0o077) !== 0 || directory.uid !== process.getuid?.())))
    throw Error('Use a private local directory')
  return root
}

function localFile(root: string, name: string) {
  const file = join(root, name)
  const info = lstatSync(file, { throwIfNoEntry: false })
  if (info && (!info.isFile() || info.nlink !== 1)) throw Error('Expected a private file')
  return file
}

/**
 * Share one machine's checkout reservations across cooperating local processes.
 * @param root - The same private, persistent directory for every writer, outside their repositories.
 * @param wait - Opt into up to one second per lock acquisition, bounded by an absolute deadline in
 * epoch milliseconds. Recheck authority under the lock before visiting. By default a busy lock throws immediately.
 * @returns A synchronous host. Each visit runs at most once. Close it after preparation.
 */
export function openLocalManager(root: string, wait?: { deadlineMs: number, current(): boolean }): ManagedHost & { close(): void } {
  privateRoot(root)
  // The lock spans the visit, but each save must survive even if the visitor stops before returning.
  const lock = new DatabaseSync(localFile(root, 'workspace-lock.sqlite'))
  let db: DatabaseSync
  try {
    db = new DatabaseSync(localFile(root, 'workspace.sqlite'))
  } catch (error) {
    lock.close()
    throw error
  }
  try {
    db.exec('PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, value TEXT NOT NULL)')
    const read = db.prepare('SELECT id, value FROM records')
    const save = db.prepare('INSERT INTO records VALUES (?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value')
    return {
      exclusive(visit) {
        if (wait) {
          const remaining = wait.deadlineMs - Date.now()
          if (!Number.isSafeInteger(wait.deadlineMs) || remaining <= 0) throw Error('Journal deadline expired')
          lock.exec('PRAGMA busy_timeout=' + Math.min(1000, remaining))
        }
        lock.exec('BEGIN IMMEDIATE')
        let active = true
        const check = () => {
          if (!active) throw Error('Journal visit closed')
        }
        try {
          if (wait && (wait.current() !== true || Date.now() >= wait.deadlineMs)) throw Error('Checkout changed or expired')
          return visit({
            all() {
              check()
              return read.all().map(row => {
                const item: ManagedRecord = JSON.parse(String(row.value))
                if (!item.ownershipRef || item.ownershipRef !== row.id) throw Error('Invalid checkout record')
                return item
              })
            },
            save(record) {
              check()
              save.run(record.ownershipRef, JSON.stringify(record))
            },
          })
        } finally {
          active = false
          lock.exec('ROLLBACK')
        }
      },
      log(id, note) {
        appendFileSync(localFile(root, 'workspace.log'), JSON.stringify({ id, note }) + '\n', { mode: 0o600 })
      },
      close() {
        db.close()
        lock.close()
      },
    }
  } catch (error) {
    db.close()
    lock.close()
    throw error
  }
}
