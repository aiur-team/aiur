// Show what is unresolved in the release plans that the host knows, as the source `publications` of the Inbox.
// `publicationHolds` alone decides what is unresolved. Real: Inbox and Release Automation. The host supplies the saved records and the viewer's right.
import { createHash } from 'node:crypto'
import { publicationHolds, type Hold } from '../../release-automation/examples/publication-holds.mts'
import type { CasePage } from '../src/inbox.ts'

type Saved = Parameters<typeof publicationHolds>

/** One saved plan with the newest read of it. Supply older plans too: a newer one never settles their targets. */
export type KnownPlan = { saved: Saved[0], read: Saved[1], batch: Saved[2], previous: Saved[3] }
/** Everything from one moment. */
export type PublicationView = {
  project: string, viewer: string, plans: readonly KnownPlan[]
  /** The present right of this viewer to the releases of this project. */
  allowed(): boolean
}
/** Authenticate `viewer` on every call and hold one view of the saved records while `read` runs. */
export type PublicationHost = {
  transact<T>(project: string, viewer: string, read: (view: PublicationView) => T): T | 'forbidden' | 'unavailable'
}

/**
 * The stable name of one exact target with its bytes. A target without a platform differs from every named one.
 * Other bytes are another case, so they cannot settle this one, and the revision of a case is always 1. It counts no uploads.
 */
export function publicationObject({ registry, name, version, platform, digest }: Hold['target']) {
  return createHash('sha256').update(JSON.stringify([registry, name, version, platform ?? null, digest])).digest('hex')
}

/**
 * One read for `inbox`. It asks no registry, records nothing and gives no right to publish or to take a case.
 * A row says that nobody has verified the target in the newest read. It can be a target that nobody tried to upload yet, and never means a failed upload.
 * The page is never complete, also if every known plan is clear, because nothing here proves that the host knows every plan of the project.
 */
export function publicationPage(project: string, viewer: string, host: PublicationHost): CasePage | 'forbidden' | 'unavailable' {
  return host.transact(project, viewer, view => {
    const right = () => view.project !== project || view.viewer !== viewer ? 'unavailable' : view.allowed() === true ? undefined : 'forbidden'
    const refused = right()
    if (refused) return refused
    const items = view.plans.flatMap(({ saved, read, batch, previous }) => publicationHolds(saved, read, batch, previous).holds)
      .map(({ target, createdMs }) => ({ project, source: 'publications' as const, object: publicationObject(target), revision: 1, open: true, createdMs }))
    return right() ?? { complete: false, items }
  })
}
