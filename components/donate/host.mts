#!/usr/bin/env node
// The automated lead side of Donate. It hands comment numbers to the desk and publishes what the desk holds.
// It adds no rule. It never releases files, merges, approves or runs anything from a pull request.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual as same } from 'node:util'
import type { Observation } from '../repository-mirror/observe.ts'
import { checkpointSweep } from '../repository-mirror/sweep.ts'
import { openDesk } from '../work-claims/examples/desk.mts'
import { openLead } from './desk.mts'
import { answerName, operationFor, readRequest, readReturn } from './pickup.ts'
// @ts-expect-error The existing plan is plain JavaScript. The part used here is typed below.
import * as plan from './plan.mjs'
import { readOrderPage, type OrderPage, type Pick, type Standing } from './queue.ts'

const { units }: { units(page: OrderPage): { issues: number[], find(issue: number): Standing | undefined } } = plan

const repo = 'repos/aiur-team/aiur/'
const file = 'contents/docs/product-review/queue/queue.json', branch = 'handoff/v1-lead'
const queuePath = file + '?ref=' + encodeURIComponent(branch), tipPath = 'git/ref/heads/v1'
const minute = 60_000

/** What a whole trial may do, also over several starts of the host. */
export type Bounds = {
  /** One contributor, by GitHub account number, and how many pickups they may get. Without it only the time ends the trial. */
  agreed?: { account: number, tickets: number }
  /** End at the latest after this time, and after as many passes. A clock that stands still cannot extend it. */
  minutes: number
}
/** What one pass may do. */
export type Limits = {
  /** Desk decisions in one pass, in total and for one GitHub account. */
  perPass: number, perAccount: number
  /** GitHub reads in one pass. The wait after it grows with the number used. */
  reads: number
}
/** Limits for a first supervised trial. */
export const usual: Limits = { perPass: 4, perAccount: 2, reads: 250 }

/** Runs the GitHub command line with fixed arguments and returns its output. */
export type Exec = (args: string[], input?: string) => string
/** Read any path of this repository, or publish new base64 content over the one file that still has this blob sha. */
export type GitHub = { get(path: string): any, publish(content: string, sha: string): void }

/** A failed GitHub call with its HTTP status, without its text. */
export class Refused extends Error {
  status: number
  path: string
  constructor(status: number, path: string) {
    super('GitHub refused a call (' + (status || 'no answer') + ').')
    this.status = status
    this.path = path
  }
}

/** The only two things that the host can do on GitHub: read this repository, and replace one file on one branch. */
export function connect(exec: Exec): GitHub {
  function call(args: string[], input?: string) {
    try { return JSON.parse(exec(['api', '--hostname', 'github.com', '--method', ...args], input)) } catch (error) {
      throw new Refused(Number(/\(HTTP (\d{3})\)/.exec(String((error as { stderr?: unknown }).stderr))?.[1] ?? 0), args[1].slice(repo.length))
    }
  }
  return {
    get: path => call(['GET', repo + path]),
    // GitHub compares sha with the current file, so an update by anyone else is never overwritten.
    publish: (content, sha) => void call(['PUT', repo + file, '--input', '-'],
      JSON.stringify({ message: 'docs: update Donate claims from the desk [skip netlify]', branch, sha, content })),
  }
}

/** A comment that waits for its turn. Only its number reaches the desk. `pass` is its last turn, `failed` counts refusals. */
type Waiting = { id: number, issue: number, account: number, kind: 'request' | 'return', op: string, base?: string,
  /** The draft that a return names, or the open PR that a request continues. */
  work?: { pr: number, head: string }, pr?: number, pass: number, failed: number }
/** What waits for the desk. Losing it costs another read, never a second decision. */
type Position = { waiting: Waiting[], pass: number, published: Claim[] }
/** The desk's last words on a request. After any other answer, also one that is new here, the request waits and is tried again. */
const final: ReadonlySet<string> = new Set(['confirmed', 'ended', 'lost', 'withdrawn'])
type Claim = [issue: number, generation: string, packetDigest: string]

/** The run has to end and a person has to look. */
class Halt extends Error {}
/** This pass has used its GitHub reads. */
class Spent extends Error {}
/** The time of the trial is over. Nothing more may be decided or published. */
class Over extends Error {}
/** What decides whose turn it is. */
type Turn = { id: number, issue: number, account: number, pass: number, failed: number }
const halt = (message: string): never => { throw new Halt(message) }
const name = (row: Pick): Claim => [row.issue, row.generation, row.packetDigest]
/** The Scheduler's reasons that say what it could not read. Every other one is a decision. */
const unread = /^(?:cannot read |unknown |refresh queue$|missing history$|something moved )/
const among = (rows: Claim[]) => {
  const keys = new Set(rows.map(row => row.join()))
  return (row: Claim) => keys.has(row.join())
}

function openPosition(dir: string) {
  const path = join(dir, 'host.json')
  // Comments already handed on are only in this file. Without it the reader has to start again.
  if (!existsSync(path)) rmSync(join(dir, readerFile), { force: true })
  const empty: Position = { waiting: [], pass: 0, published: [] }
  const position: Position = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : empty
  return { position, save: () => store(dir, 'host.json', position) }
}

/** Keep what the desk can read. Everything else in a comment is ignored, and its text is never kept. */
function read(row: any): Waiting | undefined {
  if (row?.user?.type !== 'User' || row.created_at !== row.updated_at) return
  if (![row.id, row.user.id].every(Number.isSafeInteger)) return
  const request = readRequest(row.body), back = readReturn(row.body), found = request ?? back
  if (!found) return
  return { id: row.id, issue: found.issue, account: row.user.id, kind: request ? 'request' : 'return',
    op: request ? operationFor(row.user.id, request) : back!.op,
    ...(request && { base: request.base, ...(request.pr && { pr: request.pr }) }), ...(back?.work && { work: back.work }), pass: 0, failed: 0 }
}

const readerFile = 'host.reader.sqlite'
const source = { repoId: '1241902373', scope: 'aiur', visibility: 'public' }
const observed = (row: any): Observation => ({ ...source, kind: 'comment', objectId: String(row?.id ?? ''), version: row?.updated_at ?? '',
  normalizedHash: createHash('sha256').update(String(row?.body)).digest('hex'), source: 'sweep' })

/**
 * Read new and changed comments in order, a few pages at a time. Repo Events keeps the position and every comment that
 * was not handed on yet. Its file holds numbers, times and digests, never a text.
 * @param since - Where a new file starts.
 * @param hand - Takes one comment, or nothing if it is gone. False means later.
 */
function openReader(dir: string, get: GitHub['get'], since: string, hand: (id: number, row?: unknown) => boolean) {
  const db = new DatabaseSync(join(dir, readerFile), { timeout: 5000 })
  const fetch = (id: string) => {
    try { return get('issues/comments/' + id) } catch (error) {
      if (!(error instanceof Refused) || error.status !== 404) throw error
    }
  }
  return { [Symbol.dispose]: () => db.close(), async read() {
    for (let page = 0; page < 3; page++) {
      const rows = new Map<string, unknown>()
      let full = false
      const { state, undelivered } = await checkpointSweep(source, db, {
        async read({ since: cursor }) {
          const from = cursor ?? since, found = get('issues/comments?sort=updated&direction=asc&per_page=100&since=' + encodeURIComponent(from))
          if (!Array.isArray(found) || !found.every((row, i) => typeof row?.updated_at === 'string' &&
            row.updated_at >= (i ? found[i - 1].updated_at : from.slice(0, 19)))) throw Error('Incomplete comment list.')
          const until = found.at(-1)?.updated_at ?? from
          full = found.length === 100
          // Nothing of this page is saved, so the position stays before it.
          if (full && until === from) halt('More than 100 comments changed in the second ' + until + '. Later comments are not read. A person must look.')
          // Each page is a whole step that ends at its last time. An edit moves a comment to the end and can hide no other.
          return { items: found.map(row => { const item = observed(row); rows.set(JSON.stringify(item), row); return item }), next: null, until }
        },
        // Two versions of one comment in the same second. Only a fresh read can tell.
        async reread(item) {
          const row = fetch(item.objectId)
          return row ? observed(row) : { ...item, deleted: true }
        },
        async deliver(_event, item) {
          return hand(Number(item.objectId), item.deleted ? undefined : rows.get(JSON.stringify(item)) ?? fetch(item.objectId))
        },
      }, 10)
      if (!full || state !== 'complete' || undelivered) return
    }
  } }
}

/**
 * Choose whose turn it is. Each ticket gets one turn before any gets a second, and the one that waited longest goes first.
 * On one ticket the earlier comment goes first, and one that was refused goes behind the others.
 * One account gets a few turns in each pass, so its flood cannot keep others away.
 */
export function turns<T extends Turn>(waiting: readonly T[], { perPass, perAccount }: { perPass: number, perAccount: number }): T[] {
  const queues = [...Map.groupBy(waiting, ({ issue }) => issue).values()].map(rows => ({
    last: Math.max(...rows.map(({ pass }) => pass)), rows: rows.sort((a, b) => a.failed - b.failed || a.id - b.id) }))
  const order = queues.flatMap(({ last, rows }) => rows.map((row, turn) => ({ row, turn, last })))
    .sort((a, b) => a.turn - b.turn || a.last - b.last || a.row.id - b.row.id)
  const used = new Map<number, number>(), chosen: T[] = []
  for (const { row } of order) {
    const turn = used.get(row.account) ?? 0
    if (chosen.length === perPass) break
    if (turn >= perAccount) continue
    used.set(row.account, turn + 1)
    chosen.push(row)
  }
  return chosen
}

/** One reservation of this trial. `ended` means that its return was handled. Only a checked open draft counts. */
type Pickup = { op: string, issue: number, ended?: true, draft?: { pr: number, head: string } }
type End = { person: boolean, reason: string }
/** The original bounds and the progress. No start of the host changes the bounds. */
type Trial = Bounds & { startMs: number, endMs: number, passes: number, pickups: Pickup[], end?: End }

const trialFile = 'host.trial.json'
function store(dir: string, name: string, value: object) {
  writeFileSync(join(dir, name + '.next'), JSON.stringify(value), { mode: 0o600, flush: true })
  renameSync(join(dir, name + '.next'), join(dir, name))
}
const trialIn = (dir: string): Trial | undefined =>
  existsSync(join(dir, trialFile)) ? JSON.parse(readFileSync(join(dir, trialFile), 'utf8')) : undefined

/**
 * Save the bounds of a new trial. This is the only way to get one. An open trial is never replaced, and a finished one is kept beside it.
 * @param dir - The lead's private folder.
 */
export function begin(dir: string, { agreed, minutes }: Bounds, clock: () => number = Date.now) {
  using _lock = alone(dir)
  const earlier = trialIn(dir), startMs = clock()
  if (earlier && !earlier.end) throw Error('A trial is still open in this folder. Continue it with resume.')
  if (earlier) renameSync(join(dir, trialFile), join(dir, 'host.trial-' + earlier.startMs + '.json'))
  store(dir, trialFile, { ...(agreed && { agreed }), minutes, startMs, endMs: startMs + minutes * minute, passes: 0, pickups: [] } satisfies Trial)
}

/** Only one host may use this folder. The lock ends with its process. */
function alone(dir: string) {
  const lock = new DatabaseSync(join(dir, 'host.lock.sqlite'), { timeout: 0 })
  try { lock.exec('BEGIN EXCLUSIVE') } catch (error) {
    lock.close()
    if ((error as { errcode?: number }).errcode === 5) throw Error('Another host already uses this folder.')
    throw error
  }
  return lock
}

const reason = (error: unknown) => !(error instanceof Error) || 'code' in error || error instanceof TypeError || error instanceof SyntaxError
  ? 'Cannot read the desk or GitHub.' : error.message

/** The host's surroundings. A test replaces them. */
export type Setting = {
  github: GitHub, head(): string, limits?: Partial<Limits>, clock?: () => number
  /** Becomes true when a person asks for the end. The current step still finishes. */
  stopping?: () => boolean
  sleep?(ms: number): Promise<unknown>, log?(line: string): void
  /**
   * Publish the lead's answer for each pickup from an earlier V1 commit. Only an offline replay sets this, and the command line never
   * does. It is the lead's choice and no donor's agreement. The host then has to run from the root of the lead's checkout.
   */
  answers?: boolean
}

/**
 * Continue the trial that `begin` saved. Repeat one pass until a limit, a stop or a fact that needs a person.
 * Each pass starts from the desk, so a restart repeats nothing, and it gets no new time, pass or pickup.
 * Files stay held after a return. Nothing here can show that a donor stopped.
 * @param dir - The lead's private folder. Only one host can use it at a time.
 * @returns Why the run ended. `person` means that somebody has to look before the next start.
 */
export async function run(dir: string, setting: Setting): Promise<End> {
  const { github, head, clock = Date.now, stopping = () => false, sleep = delay, log = console.log, answers = false } = setting
  const limits = { ...usual, ...setting.limits }
  using _lock = alone(dir)
  const saved = trialIn(dir)
  if (!saved) throw Error('No trial in this folder. Only start creates one.')
  const trial = saved, { agreed } = trial
  if (trial.end) return trial.end
  const record = () => store(dir, trialFile, trial)
  const inTime = () => { if (clock() >= trial.endMs) throw new Over() }
  let reads = 0
  /** What the open question to the lead is about. `moved` stays if any of its reads saw something else, also if that changed back. */
  let question: { sha: string, base: string, desk: ReturnType<typeof rows>, moved: boolean } | undefined
  // A desk decision follows its last read without a pause. So a slow read cannot carry one past the end.
  const get = (path: string) => {
    if (++reads > limits.reads) throw new Spent()
    const answer = github.get(path)
    inTime()
    if (question && ((path === queuePath && answer?.sha !== question.sha) || (path === tipPath && answer?.object?.sha !== question.base) ||
      !same(rows(), question.desk))) question.moved = true
    return answer
  }
  const location = JSON.parse(readFileSync(join(dir, 'location.json'), 'utf8')), desk = openDesk(location, clock), rows = () => desk.snapshot().outstanding
  const lead = openLead(dir, { get, clock, head() {
    const at = head()
    if (question && at !== question.base) question.moved = true
    return at
  } })
  const { position, save } = openPosition(dir)
  using comments = openReader(dir, get, new Date(clock() - 7 * 24 * 60 * minute).toISOString(), (id, row) => {
    if (position.waiting.length >= 500) return false
    const rest = position.waiting.filter(other => other.id !== id), line = read(row)
    // Nobody else can fill the list of this trial. A pickup is public, so its return counts only from the account that holds it.
    const holder = line?.kind === 'return' ? desk.lookup(line.op)?.assignment.holder : undefined
    const found = line && (holder ? holder === 'github-' + line.account : !agreed || line.account === agreed.account) ? line : undefined
    if (line && !found) log((line.kind === 'request' ? 'Request' : 'Return') + ' on #' + line.issue + ': outside this trial.')
    // A changed comment loses its place. The desk would refuse it as well.
    if (found || rest.length < position.waiting.length) {
      position.waiting = found ? [...rest, found] : rest
      save()
    }
    return true
  })

  /**
   * Compare published claims with the one desk. An unresolved one must match exactly, also when it has expired.
   * An ended one left only its generation, so the page may still show it until the next write.
   */
  function held() {
    const { outstanding, generation } = desk.snapshot()
    const open = among(outstanding.map(row => [Number(row.workKey), row.generation, row.packetDigest]))
    const ended = ([issue, last]: Claim) => /^[1-9]\d*$/.test(last) && BigInt(last) <= BigInt(generation(String(issue))) &&
      !outstanding.some(row => row.workKey === String(issue) && row.generation === last)
    return { open, known: (row: Claim) => open(row) || ended(row) }
  }

  /** Read the public queue and compare it with the desk. Reads for publishing do not count against the limit of a pass. */
  async function queue() {
    const row = github.get(queuePath)
    const page = await readOrderPage(() => row)
    return { page, sha: row.sha as string, text: Buffer.from(row.content, 'base64').toString('utf8') }
  }

  /**
   * Change only the claims, and only on the exact page that was checked. GitHub refuses the update if anyone changed the file since.
   * Then the next pass checks the new page from the start. A queue file in another format is left alone.
   */
  async function write({ page, sha, text }: Awaited<ReturnType<typeof queue>>, claims: Pick[]) {
    if (JSON.stringify(page, null, 2) + '\n' !== text) halt('The queue file has another format.')
    const next = JSON.stringify({ ...page, claims }, null, 2) + '\n'
    if (next === text) return
    inTime()
    github.publish(Buffer.from(next).toString('base64'), sha)
    if ((await queue()).text !== next) throw Error('Publication not confirmed.')
    log('Published ' + claims.length + ' claims.')
  }

  async function check() {
    const read = await queue(), { page } = read, base: string = github.get(tipPath).object.sha
    if (page.mode !== 'pickup') halt('The queue is not open for pickup.')
    if (head() !== base || page.base !== base) halt('V1 moved. Refresh the queue and this checkout.')
    const published = (page.claims ?? []).map(name), { open, known } = held()
    if (!published.every(known)) halt('The queue names a pickup that this desk does not know. Another or an older desk may exist.')
    if (!position.published.filter(open).every(among(published))) halt('A published claim is missing from the queue.')
    // An answer changes only the public name. So every other field of a claim has to be the desk's already, also the order of its files, and
    // no claim is there twice.
    if (answers && !lead.claims().every(row => {
      const shown = (page.claims ?? []).filter(other => name(other).join() === name(row).join())
      return shown.length < 2 && shown.every(other => same({ ...other, op: row.op }, row))
    })) halt('A published claim differs from the desk.')
    return { ...read, base }
  }

  /**
   * The desk's claims, each with the Scheduler's one answer for this V1 commit in its public name. The answer counts only if every read for it
   * saw the page, V1 and desk that were checked. Without evidence the published name stays, so nothing is allowed again, and an `allowed` for
   * this commit ends.
   */
  async function answered({ page, sha, base }: Awaited<ReturnType<typeof check>>) {
    const asked = question = { sha, base, desk: rows(), moved: false }
    const { claims, waiting } = await lead.follow().finally(() => { question = undefined })
    const again = await check(), plain = lead.claims()
    if (asked.moved || again.sha !== sha || !same(rows(), asked.desk)) throw Error('Something changed during the question.')
    for (const { issue, decision, reason } of waiting) log('Pickup on #' + issue + ': ' + decision + ', ' + reason + '.')
    return claims.map((row, i) => {
      if (!waiting.some(({ issue, reason }) => issue === row.issue && unread.test(reason))) return row
      const { op } = plain[i], shown = (page.claims ?? []).find(other => name(other).join() === name(row).join())?.op
      return { ...row, op: shown === answerName(op, base, 'allowed') ? answerName(op, base, 'hold') : shown ?? op }
    })
  }

  async function publish() {
    // This list is another look at the desk. It fails as well if the clock has moved back since the check.
    const checked = await check(), claims = (answers ? await answered(checked) : lead.claims()).sort((a, b) => a.issue - b.issue)
    await write(checked, claims)
    position.published = claims.map(name)
    save()
    return { base: checked.base, page: { ...checked.page, claims } }
  }

  /**
   * Work without a ticket, such as a review, has no place on the page. So the page would offer its files to donors,
   * and the desk would refuse every request for them. Only the lead can put a hold on such a ticket.
   */
  function announced(page: OrderPage) {
    const hidden = new Set(lead.unlisted()), all = units(page)
    const open = all.issues.filter(issue => {
      const unit = all.find(issue)
      return !unit?.waits.length && unit?.task?.files.some(name => hidden.has(name))
    })
    if (open.length) halt('Work without a ticket holds files of ' + open.map(issue => '#' + issue).join(', ') + '. Put a queue hold there.')
  }

  /**
   * A donor can take back a request that nobody answered. Confirming it later would hold files for nobody.
   * The desk refuses the request by itself, but it has no answer for a return without a pickup, so that line would wait forever.
   * A request is always read before its return. Without one, nothing is left to return.
   */
  function withdraw() {
    for (const back of position.waiting.filter(row => row.kind === 'return')) {
      const ask = position.waiting.find(row => row.kind === 'request' && row.op === back.op && row.account === back.account)
      // The desk handles the return of any pickup that it decided.
      if (desk.lookup(back.op)) continue
      position.waiting = position.waiting.filter(row => row !== ask && row !== back)
      log(ask ? 'Request on #' + ask.issue + ': withdrawn before an answer.' : 'Return on #' + back.issue + ': no such pickup.')
    }
  }

  /** A pickup is written down before the desk decides. Afterwards, also after a crash, only the desk says whether it exists. */
  function reconcile() {
    trial.pickups = trial.pickups.filter(({ op }) => desk.lookup(op))
    record()
  }

  /** Only the agreed contributor gets a pickup, and never more than agreed. One that ended without a draft is not replaced. */
  const room = ({ op, account }: Waiting) => !agreed || trial.pickups.some(pickup => pickup.op === op) ||
    (account === agreed.account && trial.pickups.length < agreed.tickets)
  /** A newer return that has no answer yet puts the earlier one in doubt. Then that draft does not count. */
  const unsettled = (op: string) => position.waiting.some(row => row.kind === 'return' && row.op === op)
  const drafts = () => new Set(trial.pickups.flatMap(({ op, issue, draft }) => draft && !unsettled(op) ? [issue] : [])).size

  /** The desk has checked who returned it, the head and the files. A draft also has to be open for review. */
  function draftOf({ work, account }: Waiting) {
    if (!work) return
    const pr = get('pulls/' + work.pr)
    return pr?.state === 'open' && pr.draft === true && pr.user?.id === account && pr.base?.ref === 'v1' && pr.head?.sha === work.head ? work : undefined
  }

  async function handback(row: Waiting) {
    const { op, recorded } = await lead.handback(row.id)
    // A clock behind the desk's latest time also records nothing. Then this is no answer, and the return waits.
    if (!recorded) desk.snapshot()
    const pickup = trial.pickups.find(other => other.op === op), draft = recorded ? draftOf(row) : undefined
    if (pickup) {
      pickup.ended = true
      // A later return of the same pickup names its newest head.
      pickup.draft = draft
      record()
    }
    return (!recorded ? 'not recorded, because this pickup had expired or ended.' : draft ? 'checked, with an open draft.'
      : row.work ? 'checked, but its PR is no open draft.' : 'checked, without work.') + ' Its files stay held.'
  }

  async function take({ id, op, issue }: Waiting) {
    if (!trial.pickups.some(pickup => pickup.op === op)) trial.pickups.push({ op, issue })
    record()
    try { return (await lead.take(id)).result } finally { reconcile() }
  }

  async function decide(row: Waiting) {
    const done = () => { position.waiting = position.waiting.filter(({ id }) => id !== row.id) }
    const label = (row.kind === 'request' ? 'Request' : 'Return') + ' on #' + row.issue + ': '
    row.pass = position.pass
    try {
      if (row.kind === 'return') {
        const text = await handback(row)
        done()
        // Earlier lines of this pickup are settled with it. The desk never goes back to an older return, so that one would stay open.
        position.waiting = position.waiting.filter(({ op, id }) => op !== row.op || id > row.id)
        log(label + text)
      } else {
        const result = await take(row)
        if (final.has(result)) done()
        else row.failed++
        log(label + result + '.')
      }
    } catch (error) {
      if (error instanceof Refused && error.status === 404 && error.path === 'issues/comments/' + row.id) {
        done()
        log(label + 'the comment is gone.')
      } else if (error instanceof Refused && error.status === 404 && error.path === 'pulls/' + (row.work?.pr ?? row.pr)) {
        // Only this line is wrong. It must not fail the pass for everyone.
        row.failed++
        log(label + 'not accepted. Its pull request does not exist.')
      } else if (error instanceof Refused || error instanceof Spent || error instanceof Over || (error as { code?: unknown }).code) throw error
      else {
        row.failed++
        log(label + 'not accepted. ' + reason(error))
      }
    }
    save()
  }

  async function pass() {
    reads = 0
    position.pass++
    reconcile()
    // Publish first. An earlier run may have decided something that nobody has seen yet.
    const { base, page } = await publish()
    announced(page)
    try {
      await comments.read()
      // A request names its V1 commit, so it can never be accepted after V1 moved.
      position.waiting = position.waiting.filter(row => row.kind === 'return' || row.base === base)
      withdraw()
      save()
      // A refused comment waits longer each time, up to half an hour. A donor at their limit is refused as well.
      const ready = position.waiting.filter(row => (row.kind === 'return' || room(row)) && (!row.failed || position.pass - row.pass >= Math.min(2 ** row.failed, 30)))
      // A return makes room for the next request of the same donor, so it goes first.
      for (const row of turns(ready, limits).sort((a, b) => Number(a.kind === 'request') - Number(b.kind === 'request'))) {
        if (stopping()) break
        // An earlier row of this pass can take the last place.
        if (row.kind === 'return' || room(row)) await decide(row)
      }
    } catch (error) {
      if (!(error instanceof Spent)) throw error
      log('Read limit of this pass reached. The rest waits for the next one.')
    }
    await publish()
  }

  /** End the trial for good. A later start only repeats this answer. */
  function finish(why: string, person: boolean) {
    const [count, all] = [drafts(), agreed?.tickets ?? 0]
    // An answer that stays open until the end is named, so that nobody has to find it in the log.
    const open = [...new Set(position.waiting.filter(row => row.kind === 'return' || room(row)).map(row => '#' + row.issue))].sort().join(', ')
    trial.end = { person: person && !!agreed, reason: why + (agreed ? ' ' + count + ' of ' + all + ' agreed drafts are verified.' +
      (count < all ? ' The trial is incomplete.' : '') : '') + (open && ' Still without a final answer: ' + open + '.') }
    record()
    return trial.end
  }

  /**
   * Tell the lead about each confirmed pickup of this trial whose claim the host never read back. That is no proof that the page lacks it,
   * because a write can succeed and lose its reply. Only the desk and the last confirmed page are used, and nothing is decided or kept.
   */
  function unverified() {
    try {
      // The desk remembers the latest time it is given. A wrong clock at the end must not stop its next user, so it gets none here.
      const look = openDesk(location, () => 0), seen = among(position.published)
      const open = trial.pickups.flatMap(({ op, issue }) => {
        const row = look.lookup(op), held = row?.status === 'acknowledged' || row?.status === 'returned'
        return held && !seen([issue, row.assignment.generation, row.assignment.packetDigest]) ? ['#' + issue] : []
      })
      if (open.length) log('Confirmed pickup without a verified publication: ' + [...new Set(open)].join(', ') + '. Compare the desk with the page, which may already show it.')
    } catch { /* Without the desk nothing is known. The run still ends with its own reason. */ }
  }

  async function repeat(): Promise<End> {
    for (let failures = 0; ;) {
      if (stopping()) return { person: false, reason: 'Stopped by a person. The trial is still open.' }
      // Here something is missing, if only the last confirmed publication.
      if (clock() >= trial.endMs || trial.passes >= trial.minutes) {
        const end = finish('The time limit is reached.', true)
        unverified()
        return end
      }
      // The pass saves this count before it does anything else.
      trial.passes++
      try {
        await pass()
        failures = 0
      } catch (error) {
        if (error instanceof Over) continue
        if (error instanceof Halt) throw error
        log('Pass not finished. ' + reason(error))
        if (++failures === 10) {
          unverified()
          halt('Ten passes failed in a row.')
        }
      }
      if (agreed && !failures && trial.pickups.length >= agreed.tickets && trial.pickups.every(({ op, ended }) => ended && !unsettled(op)))
        return finish('Every agreed pickup has ended.', drafts() < agreed.tickets)
      // Stay below 3000 reads in an hour. After a failure wait longer each time.
      await sleep(Math.min(Math.max(minute, reads * 1200, failures && minute * 2 ** failures), 15 * minute, Math.max(trial.endMs - clock(), 0)))
    }
  }

  // The published claims stay as they are in every case.
  try { return await repeat() } catch (error) {
    if (!(error instanceof Halt)) throw error
    return { person: true, reason: error.message }
  }
}

async function main([action, dir, ...rest]: string[]) {
  const usage = 'Use start with the private folder, --account, --tickets and --minutes, or resume with the folder alone.'
  const [a, account, b, tickets, c, minutes] = rest, number = /^[1-9]\d{0,11}$/
  const fresh = action === 'start'
  if (!dir || (fresh ? rest.length !== 6 || a !== '--account' || b !== '--tickets' || c !== '--minutes' || ![account, tickets, minutes].every(n => number.test(n)) ||
    Number(tickets) > 9 || Number(minutes) > 1440 : action !== 'resume' || rest.length)) throw Error(usage)
  const root = resolve(import.meta.dirname, '../..')
  const command = (name: string, args: string[], input?: string) => execFileSync(name, args,
    { cwd: root, encoding: 'utf8', timeout: 20_000, maxBuffer: 16 * 1024 * 1024, input, stdio: ['pipe', 'pipe', 'pipe'] })
  if (command('git', ['status', '--porcelain'])) throw Error('Use a clean trusted checkout.')
  if (fresh) begin(dir, { agreed: { account: Number(account), tickets: Number(tickets) }, minutes: Number(minutes) })
  const ended = new AbortController()
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => ended.abort())
  const answer = await run(dir, {
    github: connect((args, input) => command('gh', args, input)),
    head: () => command('git', ['rev-parse', 'HEAD']).trim(),
    stopping: () => ended.signal.aborted,
    sleep: ms => delay(ms, undefined, { signal: ended.signal }).catch(() => {}),
  })
  console.log(answer.reason, answer.person ? 'A person must look before the next start.' : '')
  if (answer.person) process.exitCode = 2
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch(error => {
    console.error('Host not running.', reason(error))
    process.exitCode = 2
  })
}
