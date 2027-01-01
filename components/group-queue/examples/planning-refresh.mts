// Publish a new planning page of the Build Queue only if the project still looks as it did when the page was built.
// Offline example. The host supplies every read, the existing builder, its desk check and its conditional publisher. It has no timer and starts no work.
// `observePlanning` and `publishPlanning` fit into `read` and `publish` of a refresh request (queue-refresh.mts) through a small adapter of the host:
// 1. `read` adds the `readings`, with the desk's claims that `Seen` lacks, and `seen` for each asked object. Read those objects before the lists, also closed ones.
// 2. `publish` returns null if `read.heads.branch` is not `order.revision`. Otherwise it replaces a page that someone published between `page` and `read`.
// 3. It saves `evidence` with the page, and returns null for every status except `published` and `current`. Only those two close the request.
import { isDeepStrictEqual as same } from 'node:util'

/** The V1 commit, the commit of the branch that holds the page, and the mode of the page there. */
export type Heads = { base: string, branch: string, mode: string }
/** `revision` changes with everything that the page takes from this issue. `needs` has all its blockers once, also the closed ones. */
export type Issue = { number: number, revision: string, needs: readonly { number: number, open: boolean }[] }
/** An open pull request into V1, with each file once, as GitHub's REST API names it and its status. `changed` is the number of files that GitHub reports for it. */
export type Pull = { number: number, head: string, changed: number, files: readonly { filename: string, status: string, previous_filename?: string }[] }
/** `complete` is true only if every page of the list was read, and for issues also every page of each issue's blockers. A blocker that is missing in both reads is not noticed here. */
type Listing<T> = { complete: boolean, rows: readonly T[] }
export type Inputs = { issues: Listing<Issue>, pulls: Listing<Pull> }
export type Seen = { heads: Heads, inputs: Inputs }
/** `digest` covers all bytes of the page. A revision name alone can be used twice. */
export type Page = { revision: string, digest: string }

/** Limit the time of each call. An error is a missing answer. */
export type PlanningHost<P extends Page> = {
  heads(): Promise<Heads>
  /** A complete new read on each call. */
  inputs(): Promise<Inputs>
  /**
   * The same facts must give the same page, also its revision name. Do not count revisions, and do not show the time or `heads.branch` in it.
   * Otherwise the next pass cannot recognize a page whose reply was lost, and publishes it a second time.
   */
  build(seen: Seen): Promise<P>
  /** Take the lock that every user of the Work Claims desk shares, and keep it until the answer. */
  exclusive<T>(decide: () => Promise<T>): Promise<T>
  /** The tickets that the page offers although the desk holds them now. Fail if the desk or the page cannot be compared. */
  deskGaps(page: P): readonly number[] | Promise<readonly number[]>
  /** Write the page only over this commit of its branch. `refused` means that nothing was written. An error says nothing about it. */
  publish(page: P, over: string): Promise<'sent' | 'refused'>
  /** The page on its branch now, or null if there is none yet. */
  readback(): Promise<Page | null>
  /** Record that this page covers the facts that it was built from. */
  acknowledge(page: P, seen: Seen): Promise<void>
}

/**
 * - `published`, `current`: exactly this page was read back and acknowledged. `current` needed no write. `lostReply` marks a write without an answer.
 * - `withheld`: nothing was written. `refused`: the publisher wrote nothing. Both need a fresh pass.
 * - `unconfirmed`: a write may exist or still arrive, or its acknowledgement is missing. A fresh pass reads what is there.
 * - `held`: the page is not in planning mode. Another owner publishes it, so do not repeat this pass.
 */
export type Outcome = { status: 'published' | 'current' | 'withheld' | 'refused' | 'unconfirmed' | 'held', reasons: string[], lostReply?: true }

const named = (value: unknown) => typeof value === 'string' && !!value.trim()
const numbered = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0
const exact = (there: Page | null, page: Page) => there?.revision === page.revision && there.digest === page.digest

/** Read the heads first, so that a landing during the longer lists shows in the later check. */
export async function observePlanning(host: Pick<PlanningHost<Page>, 'heads' | 'inputs'>): Promise<Seen> {
  return { heads: await host.heads(), inputs: await host.inputs() }
}

/** Index one list by number, without the order in which its rows or their parts arrived. Nothing is returned if a part is missing. */
function index<T extends { number: number }>(list: Listing<T>, valid: (row: T) => boolean, key: (row: T) => unknown[]) {
  if (list?.complete !== true || !Array.isArray(list.rows) || !list.rows.every(row => numbered(row?.number) && valid(row))) return
  const rows = new Map(list.rows.map(row => [row.number, key(row)]))
  return rows.size === list.rows.length ? rows : undefined
}
const sorted = (rows: readonly unknown[][]) => rows.map(row => JSON.stringify(row)).sort()

/** A row that is listed twice can hide a missing one, also if the count is right. */
const once = (keys: readonly unknown[]) => new Set(keys).size === keys.length

/** The file statuses of GitHub's REST API. Its GraphQL API has other names, which could hide a rename. */
const statuses = ['added', 'removed', 'modified', 'renamed', 'copied', 'changed', 'unchanged']

const lists = ({ issues, pulls }: Inputs) => ({
  issue: index(issues, ({ revision, needs }) => named(revision) && Array.isArray(needs) && needs.every(need => numbered(need?.number) && typeof need.open === 'boolean') &&
    once(needs.map(need => need.number)),
    ({ revision, needs }) => [revision, sorted(needs.map(need => [need.number, need.open]))]),
  // A moved file also occupies its old name, so a rename without one is incomplete. The source of a copy stays as it is, so a copy needs none.
  pull: index(pulls, ({ head, changed, files }) => named(head) && Array.isArray(files) && files.length === changed &&
    files.every(file => named(file?.filename) && statuses.includes(file.status) && (file.status !== 'renamed' || named(file.previous_filename))) && once(files.map(file => file.filename)),
  ({ head, files }) => [head, sorted(files.map(file => [file.filename, file.status, file.previous_filename ?? null]))]),
})

/** Name everything that is missing in either reading or differs between them. */
function changes(before: Inputs, now: Inputs) {
  const old = lists(before), fresh = lists(now)
  return (['issue', 'pull'] as const).flatMap(kind => {
    const was = old[kind], is = fresh[kind]
    if (!was || !is) return ['incomplete ' + kind + ' list']
    return [...new Set([...was.keys(), ...is.keys()])].filter(n => !same(was.get(n), is.get(n))).map(n => kind + ' #' + n)
  })
}

/**
 * Build a page from `seen`, read the whole project again and publish only if nothing differs.
 * The last reads are the desk and then the heads, both under the lock. The lock keeps the desk still and the publisher protects the branch of the page.
 * V1, an issue or a pull request can still move after its last read, also before the write arrives. So the page is a plan for these facts only.
 * The change has to ask for the next pass, and each reservation checks again.
 */
export async function publishPlanning<P extends Page>(seen: Seen, host: PlanningHost<P>): Promise<Outcome> {
  const { heads, inputs } = structuredClone(seen)
  const end = (status: Outcome['status'], ...reasons: string[]): Outcome => ({ status, reasons })
  if (heads.mode !== 'planning') return end('held', 'mode is ' + heads.mode)
  let sent = false
  try {
    const gaps = changes(inputs, inputs)
    if (gaps.length) return end('withheld', ...gaps)
    const page = await host.build(structuredClone({ heads, inputs }))
    if (!named(page?.revision) || !named(page.digest)) return end('withheld', 'built page')
    return await host.exclusive(async () => {
      const moved = changes(inputs, await host.inputs())
      const taken = await host.deskGaps(page), there = await host.readback(), now = await host.heads()
      if (now.mode !== 'planning') return end('held', 'mode is ' + now.mode)
      const reasons = [...(['base', 'branch'] as const).filter(key => !named(now[key]) || now[key] !== heads[key]), ...moved, ...taken.map(n => 'desk #' + n)]
      if (reasons.length) return end('withheld', ...reasons)
      let lost = false
      if (!exact(there, page)) {
        sent = true
        const reply = await (async () => host.publish(page, heads.branch))().catch(() => undefined)
        if (reply === 'refused') return end('refused', 'publisher')
        lost = reply !== 'sent'
        if (!exact(await host.readback(), page)) return end('unconfirmed', lost ? 'no reply, and another page is there' : 'another page is there')
      }
      await host.acknowledge(page, { heads, inputs })
      return { ...end(sent ? 'published' : 'current'), ...(lost && { lostReply: true as const }) }
    })
  } catch (error) {
    return end(sent ? 'unconfirmed' : 'withheld', error instanceof Error ? error.message : 'no answer')
  }
}
