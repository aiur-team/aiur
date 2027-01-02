#!/usr/bin/env node
// The lead runs this beside the one Work Claims journal. It reads GitHub and never writes there.
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, linkSync, readdirSync, unlinkSync, writeFileSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual as same } from 'node:util'
import { continueWork } from '../group-scheduler/examples/continuation.mts'
import { reserveSelected } from '../group-scheduler/examples/team.mts'
import { openDesk, type Assignment, type Location, type Task } from '../work-claims/examples/desk.mts'
// @ts-expect-error The existing plan is plain JavaScript. The part used here is typed below.
import * as source from './plan.mjs'
import { answerName, operationFor, packetFor, readRequest, readReturn, type Handback } from './pickup.ts'
import { readOrderPage, type OrderPage, type Pick, type Standing, type Unit } from './queue.ts'

type Policy = Record<string, unknown>
type Queue = { find(issue: number, own?: string): Standing | undefined }
const { eligible, free, nextOffer, policy, repo, units }: {
  policy: Policy, repo: string, units(page: OrderPage): Queue
  free(queue: Queue, issue: number, get: Get): Promise<Standing & { task: Unit }>
  eligible(task: Unit, user: { id: number }, get: Get, project: Policy, currentPR?: number): Promise<string>
  nextOffer(user: { id: number }, get: Get, project: Policy, page: OrderPage, skipped?: object[], occupied?: string[]): Promise<{ task: Unit } | undefined>
} = source

const repoId = '1241902373'
const hour = 3_600_000
// What a donor works by: the guide and each file here that it says to open or run. A landing that changes one ends the work.
const procedure = ['donate.mjs', 'review.sh', 'SKILL.md', 'README.md', 'USAGE.md', 'PR.md', 'project.json'].map(name => 'components/donate/' + name)
// One account works on one ticket. Returned ones may wait for a check, but nobody can occupy the whole queue.
const maxHeld = 3
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const op64 = (value: string) => /^[0-9a-f]{64}$/.test(value)

type Get = (path: string) => any
/** One selected request, saved before the desk sees it. */
type Entry = { op: string, task: Task, account: number }
/** The desk keeps the first digest. A later return of the same pickup can only correct the PR head. */
type Return = Handback & { comment: number, digest: string, evidence: string }
type Options = { get: Get, head: () => string, clock?: () => number, project?: Policy }

function need(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}

/**
 * Join Donate requests to the desk that also holds internal work.
 * @param dir - A private directory with the lead's location.json. Each request stays here for recovery.
 */
export function openLead(dir: string, { get, head, clock = Date.now, project = policy }: Options) {
  const info = lstatSync(dir)
  need(info.isDirectory() && !(info.mode & 0o077), 'Use a private directory.')
  const load = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
  /** Write beside the final name, so an interrupted save never leaves half a record. */
  function save(name: string, value: object, replace = false) {
    const draft = join(dir, randomUUID() + '.tmp')
    writeFileSync(draft, JSON.stringify(value), { flag: 'wx', mode: 0o600, flush: true })
    if (replace) return renameSync(draft, join(dir, name))
    try { linkSync(draft, join(dir, name)) } catch (error) {
      // A simultaneous command saved the same request first. Use that record.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    } finally { unlinkSync(draft) }
  }
  const location: Location = load('location.json')
  need(location.repoId === repoId, 'Wrong repository.')
  const desk = openDesk(location, clock)
  let turn: Promise<unknown> = Promise.resolve()
  /**
   * Check and save as one step, also against another process on this folder. SQLite holds the file lock, so the
   * system frees it when a process dies. Nobody has to guess whether an old lock is still in use.
   */
  function alone<A extends unknown[], R>(run: (...args: A) => Promise<R>) {
    return (...args: A): Promise<R> => {
      const mine = turn.then(async () => {
        const lock = new DatabaseSync(join(dir, 'lead.lock'), { timeout: 60_000 })
        try {
          try { lock.exec('BEGIN EXCLUSIVE') } catch { throw Error('Another lead command still works in this folder. Run this one again.') }
          return await run(...args)
        } finally { lock.close() }
      })
      turn = mine.catch(() => undefined)
      return mine
    }
  }
  const entries = (): Entry[] => readdirSync(dir).filter(name => name.endsWith('.pickup.json')).map(load)

  /** Read a comment with the account that GitHub authenticated. An edited comment is refused. */
  async function comment(id: number) {
    need(Number.isSafeInteger(id) && id > 0, 'Give one comment number.')
    const row = await get('issues/comments/' + id)
    need(row?.id === id && row.user?.type === 'User' && Number.isSafeInteger(row.user.id) && row.user.id > 0 &&
      typeof row.created_at === 'string' && row.created_at === row.updated_at, 'Cannot confirm this comment.')
    return { account: row.user.id as number, body: row.body as string, at: row.created_at as string,
      issue: Number(/\/issues\/(\d+)$/.exec(row.issue_url)?.[1]) }
  }

  /** Whether the account that asked has already returned this request on its ticket. A partial list cannot rule it out. */
  async function withdrawn(op: string, { account, issue, at }: { account: number, issue: number, at: string }) {
    const rows = await get('issues/' + issue + '/comments?per_page=100&since=' + encodeURIComponent(at))
    need(Array.isArray(rows) && rows.length < 100, 'Cannot read all comments since this request.')
    return rows.some(row => row.user?.id === account && readReturn(row.body)?.op === op)
  }

  async function ownPull(number: number, account: number, issue: number) {
    const pr = await get('pulls/' + number)
    need(pr?.number === number && pr.user?.id === account && pr.base?.ref === 'v1' && pr.head?.ref === 'donate/' + issue,
      'This is not the donor’s PR.')
    return pr as { state: string, head: { sha: string } }
  }

  /**
   * All unresolved work at one moment of the desk, also internal work that nobody announced here.
   * @param answers - The public name of each pickup that the Scheduler has judged for the newest V1 commit.
   */
  function held(answers = new Map<string, string>()) {
    const { outstanding, generation } = desk.snapshot()
    const ticket = (key: string) => /^[1-9]\d*$/.test(key) && Number.isSafeInteger(Number(key))
    return {
      generation, ops: outstanding.map(row => row.op).sort(),
      /** Whether the desk would refuse this ticket and these files now. */
      holds: (issue: number, files: readonly string[]) =>
        outstanding.some(row => row.workKey === String(issue) || row.scopes.some(name => files.includes(name))),
      /** Scopes of work that has no ticket, such as a review. The public page has no place for them. */
      other: outstanding.filter(row => !ticket(row.workKey)).flatMap(row => row.scopes),
      claims: outstanding.filter(row => ticket(row.workKey)).map(({ workKey, op, generation, expiresAtMs, scopes, packetDigest, ...row }): Pick => {
        // Only a live, acknowledged pickup of a donor keeps its own name.
        const usable = row.live && row.status === 'acknowledged' && op64(op) && existsSync(join(dir, op + '.pickup.json'))
        return { issue: Number(workKey), op: answers.get(op) ?? (usable ? op : digest('held ' + op)), generation, expiresAtMs, files: scopes, packetDigest }
      }),
    }
  }

  /**
   * The claims to publish, with the Scheduler's answer about each confirmed pickup from an earlier V1 commit. The answer
   * covers only what the project knows, and counts only for that one commit. It reserves, ends and frees nothing.
   * @returns With `waiting` for the lead: each pickup that may not go on, and why.
   */
  async function follow() {
    const tip = head(), answers = new Map<string, string>(), waiting: { issue: number, decision: string, reason: string }[] = []
    for (const { op, account, task } of entries()) {
      const row = desk.lookup(op)
      if (task.base === tip || row?.status !== 'acknowledged') continue
      const issue = Number(task.workKey), { assignment } = row
      const answer = await continueWork(op, { assignment, queue: { queue: 'aiur/v1', project: 'aiur' }, procedure }, desk, async () => {
        // The donor's agreement, files and checks stay with the donor. Their own check has to add them.
        const elsewhere = { landings: 'elsewhere', local: 'elsewhere' } as const
        if ((await get('git/ref/heads/v1')).object.sha !== tip || head() !== tip) return elsewhere
        const page = { ...await readOrderPage(get, tip), claims: held().claims }, unit = units(page).find(issue, op)?.task
        // The last look before the confirmation saw no return, so look from then on.
        const at = new Date(assignment.expiresAtMs - task.ttlMs - hour).toISOString()
        return { ...elsewhere, tip, page, packetDigest: unit && packetFor(unit, assignment.base), returned: await withdrawn(op, { account, issue, at }) }
      })
      const decision = answer.decision === 'allowed' || answer.decision === 'fresh' ? answer.decision : 'hold'
      answers.set(op, answerName(op, tip, decision))
      // The detail of a failed read can name private paths.
      if ('reason' in answer) waiting.push({ issue, decision, reason: answer.reason.replace(/^(cannot read the evidence): .*/, '$1') })
    }
    return { claims: held(answers).claims, waiting }
  }

  /** The donor's comments already accept the exact scope and its end, so a lost acknowledgement does not stop the return. */
  function recordReturn({ assignment, status }: NonNullable<ReturnType<typeof desk.lookup>>, evidence: string) {
    if (status === 'reserved') desk.acknowledge(assignment)
    return desk.returnEvidence(assignment, evidence)
  }

  /** Whether the donor returned this pickup. A crash can leave the checked return here before the desk has it, so finish that first. */
  function finished(op: string) {
    const row = desk.lookup(op)
    if (!row || !existsSync(join(dir, op + '.return.json'))) return false
    // The desk takes no return after the expiry. The checked receipt then waits for the lead's reconciliation.
    return !row.live || recordReturn(row, (load(op + '.return.json') as Return).evidence)
  }

  /** Count what one account still occupies on other tickets. Time alone never makes room. */
  function makesRoom(account: number, issue: number, pr?: number) {
    const held = entries().filter(entry => entry.account === account && entry.task.workKey !== String(issue)).filter(({ op }) => {
      const status = desk.lookup(op)?.status
      return status && status !== 'released' && status !== 'reconciled'
    })
    const working = held.find(({ op }) => !finished(op))
    need(!working, 'This account has not returned #' + working?.task.workKey + '.')
    // Answering a review of an open draft adds no new ticket.
    need(pr || held.length < maxHeld, 'This account has ' + maxHeld + ' returned tickets that wait for a check.')
  }

  /**
   * Use the desk's own unresolved work, which can be newer than the published list. This catches a ticket that must
   * follow other work. The desk itself decides about the same ticket or file, so those rows stay out.
   */
  function withDesk(page: OrderPage, issue: number): OrderPage {
    if (page.mode !== 'pickup') return page
    const files = (page.donations?.[issue] as { files?: unknown } | undefined)?.files
    const shared = (name: string) => Array.isArray(files) && files.includes(name)
    return { ...page, claims: held().claims.filter(row => row.issue !== issue && !row.files.some(shared)) }
  }

  /**
   * Decide one request. Repeating it returns the same decision, also after a lost reply.
   * `withdrawn` means that its donor returned it before any decision. `refresh queue` means that the Scheduler
   * names another ticket, or none, for this donor now. `blocked` means that known work still holds the ticket or a file.
   * None of them reserves anything or uses up the request.
   */
  async function take(id: number, hours = 72) {
    need(Number.isSafeInteger(hours) && hours > 0 && hours <= 168, 'Choose 1 to 168 hours.')
    const asked = await comment(id), { account, issue } = asked
    const request = readRequest(asked.body)
    need(request && request.issue === issue, 'Not a pickup request for this ticket.')
    const op = operationFor(account, request), file = op + '.pickup.json'
    // Only a decision is replayed. Everything else is checked again.
    if (desk.lookup(op)) return settle(op, desk.reserve((load(file) as Entry).task))
    if (await withdrawn(op, asked)) return { op, result: 'withdrawn' as const }
    const base = (await get('git/ref/heads/v1')).object.sha
    need(request.base === base && head() === base, 'V1 moved. Ask for a new request.')
    const page = await readOrderPage(get, base)
    const { task: unit } = await free(units(withDesk(page, issue)), issue, get)
    need(packetFor(unit, base) === request.packet, 'The scope differs from the published one.')
    if (request.pr) need((await ownPull(request.pr, account, issue)).state === 'open', 'This PR is closed.')
    makesRoom(account, issue, request.pr)
    const task: Task = {
      action: 'acquire', repoId, workKey: String(issue), holder: 'github-' + account, op, scopes: unit.files, base,
      packetDigest: request.packet, expectedGeneration: '0', ttlMs: hours * hour,
    }
    let first: number | undefined, reason: string | undefined, seen: string[]
    return settle(op, await reserveSelected(task, {
      desk,
      // This command already holds the lock.
      exclusive: decide => decide(),
      async queue() {
        const { claims, other, ops, holds } = held(), current = { ...page, claims }
        seen = ops
        // The desk would refuse this for good, and the donor cannot see that. An open request may still win after the release.
        if (holds(issue, unit.files)) reason = 'blocked'
        // A revision continues an open PR, so it is no new choice.
        else if (!request.pr) first = (await nextOffer({ id: account }, get, project, current, [], other))?.task.issue
        // The choice covers these live checks. Otherwise they name the exact reason if this ticket cannot start at all.
        if (first !== issue) await eligible(unit, { id: account }, get, project, request.pr)
        if (!reason && !request.pr && first !== issue) reason = 'refresh queue'
        // The choice used the first page. Anything but its copy of the claims must still be the same.
        const latest = await readOrderPage(get, base), now = (await get('git/ref/heads/v1')).object.sha
        need(now === base, 'V1 moved. Ask for a new request.')
        if (!reason && !same({ ...latest, claims: [] }, { ...page, claims: [] })) reason = 'refresh queue'
        // The donor may have returned it during these reads. This last look decides: a later return ends a confirmed pickup.
        if (!reason && await withdrawn(op, asked)) reason = 'withdrawn'
        return current
      },
    }, () => {
      if (reason) return reason
      // Internal work that skipped the lock may have changed the desk meanwhile. Look again directly before the reservation.
      const now = held()
      if (now.holds(issue, unit.files)) return 'blocked'
      if (String(now.ops) !== String(seen)) return 'refresh queue'
      task.expectedGeneration = now.generation(String(issue))
      // Save before the desk sees it. An earlier attempt without a decision can name an older generation.
      save(file, { op, account, task }, true)
    }))
  }

  function settle(op: string, answer: Assignment | string) {
    if (typeof answer === 'string') return { op, result: answer }
    // The donor's own comment already accepts this exact scope and base, so delivery needs no second message.
    const acknowledged = desk.acknowledge(answer)
    return { op, result: acknowledged ? 'confirmed' as const : 'ended' as const, generation: answer.generation }
  }

  /** A return without work must not hide the donor's own open PR. */
  async function noPull(account: number, issue: number) {
    const rows = await get('pulls?state=open&base=v1&per_page=100')
    need(Array.isArray(rows) && rows.length < 100 &&
      !rows.some(row => row.user?.id === account && row.head?.ref === 'donate/' + issue), 'The donor still has an open PR.')
  }

  /**
   * Record the donor's return. A newer one replaces the PR head. The files stay occupied until release.
   * @returns With `pr` only if that draft was checked. Without it the donor kept no work.
   */
  async function handback(id: number) {
    const { account, body, issue } = await comment(id)
    const back = readReturn(body)
    need(back && back.issue === issue, 'Not a return for this ticket.')
    const file = back.op + '.pickup.json'
    need(existsSync(join(dir, file)) && (load(file) as Entry).account === account, 'Not this donor’s pickup.')
    const row = desk.lookup(back.op)
    need(row, 'No such pickup at the desk.')
    need(row.assignment.workKey === String(issue), 'This pickup belongs to another ticket.')
    if (back.work) {
      const { pr, head } = back.work
      need((await ownPull(pr, account, issue)).head.sha === head, 'The PR has another head.')
      const files = await get('pulls/' + pr + '/files?per_page=100')
      const { scopes } = row.assignment
      need(Array.isArray(files) && new Set(files.map(change => change.filename)).size === scopes.length &&
        files.every(change => ['added', 'modified'].includes(change.status) && scopes.includes(change.filename)),
        'The PR does not change exactly the assigned files.')
      // The list has no commit of its own. It belongs to this head only if the head is still the same.
      need((await ownPull(pr, account, issue)).head.sha === head, 'The PR changed during the check. Keep the files occupied.')
    } else await noPull(account, issue)
    const saved = back.op + '.return.json', proof = digest(body)
    const first = existsSync(join(dir, saved)) ? load(saved) as Return : undefined
    if (first?.digest !== proof) {
      need(!first || id > first.comment, 'A newer return is already recorded.')
      need(row.status !== 'released' && row.status !== 'reconciled', 'This pickup has already ended.')
      save(saved, { ...back, comment: id, digest: proof, evidence: first?.evidence ?? proof } satisfies Return, true)
    }
    return { op: back.op, ...(back.work && { pr: back.work.pr }), recorded: recordReturn(row, first?.evidence ?? proof) }
  }

  /**
   * Free the files after the lead checked that the donor stopped and where their edits are.
   * @param revise - Free an open PR's files only so that its author can ask for a new pickup.
   */
  async function release(op: string, { stopped, checked, revise = false }: { stopped: boolean, checked: boolean, revise?: boolean }) {
    need(op64(op) && existsSync(join(dir, op + '.return.json')), 'No verified return. Keep the files occupied.')
    need(stopped === true && checked === true, 'First confirm that the donor stopped and check their work.')
    const { account } = load(op + '.pickup.json') as Entry
    const { work, issue, evidence } = load(op + '.return.json') as Return
    finished(op)
    const row = desk.lookup(op)
    need(row && account, 'No such pickup at the desk.')
    need(row.assignment.workKey === String(issue), 'This pickup belongs to another ticket.')
    if (work) {
      const pr = await ownPull(work.pr, account, issue)
      need(pr.head.sha === work.head, 'The PR changed after the return.')
      need(pr.state === 'closed' || revise, 'The PR is still open. Keep its files occupied.')
    } else await noPull(account, issue)
    const live = row.live || row.status === 'released'
    return live ? desk.release(row.assignment, evidence)
      : desk.reconcile(row.assignment, { workerStopped: stopped, checkoutChecked: checked, digest: evidence })
  }

  /** The same lock for internal work, so that it and a donor's request are decided one after the other. */
  const exclusive = <T,>(decide: () => Promise<T>): Promise<T> => alone(decide)()
  return { take: alone(take), claims: () => held().claims, follow: alone(follow), unlisted: () => held().other, handback: alone(handback), release: alone(release), exclusive }
}

async function main([action, dir, value, ...rest]: string[]) {
  const root = resolve(import.meta.dirname, '../..')
  const run = (name: string, args: string[]) =>
    execFileSync(name, args, { cwd: root, encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  need(dir, 'Use take, claims, handback or release with the private directory.')
  need(run('git', ['status', '--porcelain']) === '', 'Use a clean trusted checkout.')
  const lead = openLead(dir, {
    get: path => JSON.parse(run('gh', ['api', '--hostname', 'github.com', 'repos/' + repo + '/' + path])),
    head: () => run('git', ['rev-parse', 'HEAD']),
  })
  if (action === 'claims' && !value) {
    const files = lead.unlisted().filter(name => name.includes('/'))
    if (files.length) console.error('Work without a ticket holds these files. Put a queue hold on each ticket that needs one: ' + files.join(', '))
    const { claims, waiting } = await lead.follow()
    for (const { issue, decision, reason } of waiting) console.error('#' + issue + ' ' + decision + ': ' + reason + '.')
    return claims
  }
  need(value, 'Missing comment or operation.')
  if (action === 'take' && rest.length <= 1) return lead.take(Number(value), rest[0] ? Number(rest[0]) : undefined)
  if (action === 'handback' && !rest.length) return lead.handback(Number(value))
  need(action === 'release' && rest.every(flag => ['--stopped', '--checked', '--revise'].includes(flag)), 'Unknown action.')
  const has = (flag: string) => rest.includes(flag)
  return { op: value, released: await lead.release(value, { stopped: has('--stopped'), checked: has('--checked'), revise: has('--revise') }) }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(answer => console.log(JSON.stringify(answer)), error => {
    // A system or provider error can name private paths.
    console.error('Hold.', 'code' in error || error instanceof SyntaxError ? 'Cannot read the desk or GitHub.' : error.message)
    process.exitCode = 2
  })
}
