// The real GitHub and Linear adapters read saved replies. The conditional edit, accounts and hosts are simulated.
// A SQLite file is the shared record. Nothing is sent to GitHub or Linear.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { githubTracker } from '../src/github.ts'
import { linearTracker } from '../src/linear.ts'
import { inspectTarget, type Adapter, type ControlIntent, type Desk, type Records } from '../src/recovery.ts'

const uid = '00000000-0000-4000-8000-000000000001'
export const github = { provider: 'github', instance: 'github.com', project: 'o/r', nativeId: '7', fields: ['title'] }
export const linear = { provider: 'linear', instance: 'org-1', project: 'P', nativeId: uid, fields: ['title'] }
export const ref = JSON.stringify(['github', 'github.com', 'o/r', '7'])
export const pause = { do: 'remove label' as const, label: 'aiur:paused' }

export function world(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'intake-consumer-')), file = join(root, 'record.sqlite')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const open = () => new DatabaseSync(file, { timeout: 5000 }), first = open(), empty: Records = { operations: new Map(), pages: [] }
  first.exec('create table record (state blob not null)')
  first.prepare('insert into record values (?)').run(serialize(empty))
  first.close()
  const w = {
    account: 'one', granted: new Map([['one o/r', 1], ['two o/r', 1], ['one P', 1]]), calls: [] as string[], sent: [] as string[], repository: 'o/r', team: 'P', revision: 1,
    events: [{ id: 1, event: 'labeled', label: { name: 'aiur:paused' } }] as { id: number, event: string, label: { name: string } }[],
    labels: ['aiur:paused', 'aiur:blocked'], lostPage: false, lose: false, vanish: false, blind: false, writable: true,
    receipts: new Map<string, { edit: ControlIntent, receipt: string }>(),
    onRead: () => {}, onSend: () => {}, onReceipt: () => {},
    /** A person changes the pause. */
    set(on: boolean) {
      w.labels = [...w.labels.filter(name => name !== 'aiur:paused'), ...(on ? ['aiur:paused'] : [])]
      w.events.push({ id: w.events.length + 1, event: on ? 'labeled' : 'unlabeled', label: { name: 'aiur:paused' } })
      w.revision++
    },
  }
  /** A new process on some host: fresh adapters, the same tracker and the same shared records. */
  function host({ installed = ['github', 'linear'], conditional = true } = {}): Desk {
    const adapters: Record<string, (account: string) => Adapter> = {
      github(account) {
        const allowed = () => w.granted.has(account + ' o/r')
        const tracker = githubTracker({
          host: 'github.com', repo: 'o/r',
          async get(path) {
            w.calls.push(account + ' ' + path)
            w.onRead()
            if (!allowed()) return { status: 404, body: { message: 'Not Found' } }
            if (path.includes('/events')) return w.lostPage ? { status: 502, body: null } : { status: 200, body: w.events }
            return { status: 200, etag: 'W/"' + w.revision + '"', body: { number: 7, title: 'Fix it', state: 'open', labels: w.labels.map(name => ({ name })),
              repository_url: 'https://api.github.com/repos/' + w.repository } }
          },
          ...(conditional && { guarded: {
            journaled: true, controls: ['aiur:paused'], authorized: () => w.writable && allowed(),
            async removeLabel({ path, label, expectedRevision, intent }) {
              assert.ok(path.startsWith('repos/o/r/issues/7/'))
              w.sent.push([account, label, expectedRevision].join(' '))
              w.onSend()
              if (w.vanish) throw new Error('connection lost')
              const last = w.events.findLast(item => item.label.name === label)
              const generation = String(w.events.findLast(item => item.event === 'reopened')?.id ?? 'created')
              if (!w.writable || !allowed() || last?.event !== 'labeled' || String(last.id) !== expectedRevision ||
                  !intent || intent.account !== account || intent.grant !== w.granted.get(account + ' o/r') ||
                  intent.generation !== generation || intent.revision !== 'W/"' + w.revision + '"') return 'stale'
              w.set(false)
              w.receipts.set(intent.key, { edit: intent, receipt: 'R' + expectedRevision })
              if (w.lose) throw new Error('connection lost')
              return { receipt: 'R' + expectedRevision, revision: String(w.events.length) }
            },
          } }),
        })
        return { ...tracker, async receipt({ key }) {
          w.onReceipt()
          if (w.blind) throw new Error('offline')
          return structuredClone(w.receipts.get(key))
        } }
      },
      linear: account => ({ fetchPage: linearTracker({ organizationId: 'org-1', projectId: 'P', states: { Y: 'open' }, async query({ variables }) {
        w.calls.push(account + ' ' + variables.id)
        const page = { nodes: [], pageInfo: { hasNextPage: false } }
        return { data: { organization: { id: 'org-1' }, issue: { id: uid, title: 'Fix it', updatedAt: 't' + w.revision, project: { id: w.team }, state: { id: 'Y', type: 'unstarted' }, labels: page, inverseRelations: page } } }
      } }) }),
    }
    return {
      account: () => w.account, grant: (account, project) => w.granted.get(account + ' ' + project),
      adapter: (provider, account) => installed.includes(provider) ? adapters[provider](account) : undefined,
      transact(change) {
        const db = open()
        try {
          db.exec('begin immediate')
          const saved = deserialize(db.prepare('select state from record').get()!.state as Uint8Array) as Records, result = change(saved)
          db.prepare('update record set state = ?').run(serialize(saved))
          db.exec('commit')
          return result
        } finally { db.close() }
      },
    }
  }
  return { w, host }
}
export async function inspect(desk: Desk, request = github) {
  const seen = await inspectTarget(desk, request)
  assert.equal(seen.kind, 'ok')
  return seen
}
