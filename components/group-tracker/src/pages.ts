import type { Desk, Inspection } from './recovery.ts'

/** The authenticated account and one tracker project. Never infer the instance from a repository name. */
export type Viewer = { account: string, provider: string, instance: string, project: string }
/** A new authorization has a distinct, never reused grant. */
export type Grant = string | number
/** One immutable page supplied by an authorized reader, at its original observation time in milliseconds. */
export type SavedPage = Viewer & {
  grant: Grant, snapshot: string, number: number, observedAtMs: number, rows: readonly Inspection['ticket'][], more: boolean
}
type Local = Pick<Desk, 'account' | 'grant' | 'transact'>

const text = (value: unknown) => typeof value === 'string' && !!value.trim()
/** @internal Read the current local authorization without calling the provider. */
export function currentGrant(desk: Local, { account, provider, instance, project }: Viewer) {
  if (![account, provider, instance, project].every(text) || desk.account() !== account) return
  const grant = desk.grant(account, project, provider, instance)
  if (typeof grant === 'string' ? text(grant) : typeof grant === 'number' && Number.isSafeInteger(grant) && grant >= 0)
    return grant
}

function belongs(page: SavedPage, viewer: Viewer, grant: Grant) {
  return page.account === viewer.account && page.provider === viewer.provider && page.instance === viewer.instance &&
    page.project === viewer.project && page.grant === grant
}

function valid(page: SavedPage) {
  if (!text(page.snapshot) || !Number.isSafeInteger(page.number) || page.number < 1 ||
      !Number.isSafeInteger(page.observedAtMs) || page.observedAtMs < 0 || typeof page.more !== 'boolean' ||
      !Array.isArray(page.rows)) return false
  return page.rows.every(row => {
    if (row?.kind !== 'ok') return false
    try {
      const ref = JSON.parse(row.ref)
      return Array.isArray(ref) && ref.length === 4 && ref[0] === page.provider && ref[1] === page.instance &&
        ref[2] === page.project && text(ref[3])
    } catch { return false }
  })
}

/** Save an authorized page once. A changed page needs a new snapshot ID. */
export function savePage(desk: Local, input: SavedPage): 'saved' | 'denied' | 'conflict' {
  const page = structuredClone(input)
  if (!valid(page) || page.grant === undefined || currentGrant(desk, page) !== page.grant) return 'denied'
  return desk.transact(({ pages }) => {
    if (currentGrant(desk, page) !== page.grant) return 'denied'
    if (pages.some(item => belongs(item, page, page.grant) && item.snapshot === page.snapshot && item.number === page.number))
      return 'conflict'
    pages.push({ ...page, next: page.more ? crypto.randomUUID() : undefined })
    return 'saved'
  })
}

/**
 * Read a saved page locally, even when the provider is offline. Missing pages stay unavailable.
 * @param cursor - Omit for the latest first page or pass the preceding page's opaque next value.
 */
export function viewPage(desk: Local, viewer: Viewer, cursor?: string) {
  const scope = { ...viewer }, grant = currentGrant(desk, scope), denied = { kind: 'denied' } as const
  if (grant === undefined) return denied
  const result = desk.transact(({ pages }) => {
    const own = pages.filter(item => belongs(item, scope, grant))
    const previous = cursor === undefined ? undefined : own.find(item => item.next === cursor)
    if (cursor !== undefined && !previous) return denied
    const page = previous
      ? own.find(item => item.snapshot === previous.snapshot && item.number === previous.number + 1)
      : own.filter(item => item.number === 1).sort((a, b) => b.observedAtMs - a.observedAtMs)[0]
    if (!page) return { kind: 'unavailable' } as const
    const { rows, observedAtMs, next } = page
    return { kind: 'ok', rows: structuredClone(rows), observedAtMs, next } as const
  })
  return currentGrant(desk, scope) === grant ? result : denied
}
