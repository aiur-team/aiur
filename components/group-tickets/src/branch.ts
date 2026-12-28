import { createHash } from 'node:crypto'
import { commitEffect, type Effect, type EffectTransaction } from '../../work-claims/src/commit.ts'

/** A reviewed GitHub pickup. Distinguish the issue incarnation from the Work Claims generation. */
export type BranchTask = Readonly<{
  project: string, repoId: string, issue: string, issueId: string, generation: string
  workKey: string, holder: string, claimGeneration: string, scope: string, role: 'writer' | 'reader'
  target: string, base: string, slug: string, announce: boolean
}>

/** The only public fields. The slug is reviewed text, never derived from an issue body. */
export type BranchPlan = Readonly<{ branch: string, ref: string, base: string, message?: string }>

function snapshot(task: BranchTask) {
  const { project, repoId, issue, issueId, generation, workKey, holder, claimGeneration, scope,
    role, target, base, slug, announce } = task
  return Object.freeze({ project, repoId, issue, issueId, generation, workKey, holder, claimGeneration,
    scope, role, target, base, slug, announce })
}

const named = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const number = (id: string) => /^[1-9][0-9]*$/.test(id)

/** Preview an absent ref at the already public, approved base. Grants no authority. */
export function planBranch(input: BranchTask): BranchPlan | undefined {
  if (!input) return
  const task = snapshot(input)
  const { project, issue, target, base, slug, announce, role, claimGeneration } = task
  if (role !== 'writer' || typeof announce !== 'boolean' ||
      !Object.entries(task).every(([key, value]) => key === 'announce' || named(value)) ||
      !number(issue) || !number(claimGeneration) || !/^[a-f0-9]{40}$/.test(base) || /^0+$/.test(base) ||
      !/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(project) ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || target.includes('..') ||
      target.split('/').some(part => !/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(part) ||
        part.endsWith('.') || part.endsWith('.lock'))) return

  const branch = 'aiur/' + issue + '-' + slug
  if (branch === target || branch.startsWith(target + '/') || target.startsWith(branch + '/')) return
  const plan = { branch, ref: 'refs/heads/' + branch, base }
  if (!announce) return Object.freeze(plan)
  const repo = 'https://github.com/' + project
  const message = 'Work branch · [' + branch + '](' + repo + '/tree/' + branch + ') from [' +
    target + ' at ' + base.slice(0, 8) + '](' + repo + '/commit/' + base + ').'
  return Object.freeze({ ...plan, message })
}

/** The op is private reconciliation data. Only body may go in the comment. */
export type BranchWrite = Readonly<
  | { kind: 'create', op: string, ref: string, base: string }
  | { kind: 'announce', op: string, issue: string, issueId: string, body: string }
>

/**
 * Read the independently authorized task, exact ref and complete managed notices for this ticket.
 * An op requires provenance from the original operation. Matching text or a matching head alone
 * has op null. Return unknown for any outstanding submission, missing coverage or unresolved reply.
 */
export type BranchView = {
  current: BranchTask | null
  branch: null | 'unknown' | { ref: string, head: string, op: string | null }
  notices?: 'unknown' | readonly { id: string, issueId: string, op: string | null, body: string }[]
}

type Decision = ReturnType<typeof commitEffect>
type Transaction = Omit<EffectTransaction, 'write'> & BranchView & { write(action: BranchWrite): undefined }

/** Ordinary GitHub hosts can supply a supervised read. Only a fenced destination may transact. */
export interface BranchDestination {
  /** Read trusted current evidence for the operator. Never execute these actions on a read. */
  observe?(task: BranchTask, actions: readonly BranchWrite[]): BranchView
  /**
   * Recheck project, issue incarnation, pinned target, new-ref policy and writer grant under lock.
   * Create only if absent. Commit the synchronous decision, effect and receipt atomically and
   * return the decision unchanged. Roll back if decide throws. No check-then-post adapter qualifies.
   */
  transact?(task: BranchTask, effect: Effect, decide: (tx: Transaction) => Decision): Decision
}

function operations(task: BranchTask, plan: BranchPlan) {
  const op = (kind: string) => JSON.stringify(['ticket-branch', task.repoId, task.issueId, task.generation, kind])
  const create = Object.freeze({ kind: 'create', op: op('create'), ref: plan.ref, base: task.base } as const)
  const actions: [typeof create, ...BranchWrite[]] = [create]
  if (plan.message) actions.push(Object.freeze({ kind: 'announce', op: op('announce'),
    issueId: task.issueId, issue: task.issue, body: plan.message }))
  return Object.freeze(actions)
}

type Actions = ReturnType<typeof operations>

function effectFor(task: BranchTask, action: BranchWrite): Effect {
  const { repoId, workKey, holder, scope, claimGeneration: generation } = task
  const digest = createHash('sha256').update(JSON.stringify([task, action])).digest('hex')
  return { repoId, workKey, holder, scope, generation, op: action.op, digest }
}

function inspect(task: BranchTask, [create, notice]: Actions, view: BranchView) {
  const { current, branch, notices } = view
  if (!current || JSON.stringify(snapshot(current)) !== JSON.stringify(task)) return 'withheld'
  if (branch === 'unknown') return 'uncertain'
  if (branch !== null && (branch.ref !== create.ref || branch.head !== create.base || branch.op !== create.op)) return 'withheld'
  if (notice?.kind !== 'announce') return branch === null ? 'create' : 'complete'
  if (!Array.isArray(notices) || notices.length > 1) return 'uncertain'
  if (branch === null) return notices.length ? 'withheld' : 'create'
  if (!notices.length) return 'announce'
  const found = notices[0]
  if (!found || !named(found.id) || found.issueId !== notice.issueId ||
      found.op !== notice.op || found.body !== notice.body) return 'withheld'
  return 'complete'
}

function accessFor(task: BranchTask, actions: Actions, tx: Transaction, action: BranchWrite, verify: boolean) {
  if (tx.access !== 'publish' && tx.access !== 'history') return tx.access
  const next = inspect(task, actions, tx)
  if (next === 'uncertain') return 'unknown'
  if (next === 'withheld') return 'denied'
  if (next === 'create' && actions.some(change => tx.receipts.has(change.op))) return 'unknown'
  if (action.kind === 'announce') {
    // Reconcile the creation receipt inside this same lock, even on final readback.
    const created = commitEffect(effectFor(task, actions[0]), {
      transactEffect(_, read) {
        return read({ claims: tx.claims, receipts: tx.receipts, nowMs: tx.nowMs,
          access: 'history', write() { throw new Error('History only') } })
      },
    })
    if (typeof created === 'string') return 'unknown'
  }
  if (verify) return next === 'complete' ? 'history' : 'unknown'
  if (next === action.kind) return tx.receipts.has(action.op) ? 'unknown' : tx.access
  return next === 'create' ? 'denied' : 'history'
}

/** Confirmed describes observed publication only. No outcome authorizes work, CI or a later push. */
export type BranchResult = { status: 'withheld' | 'uncertain' } |
  { status: 'supervised', plan: BranchPlan, next: 'inspect' | 'create' | 'announce' | 'complete' } |
  { status: 'confirmed', plan: BranchPlan }

/**
 * Recover by replaying the same pickup. Re-read the destination after the last write.
 * A host without atomic Work Claims support receives operator guidance only.
 */
export function publishBranch(input: BranchTask, destination: BranchDestination): BranchResult {
  if (!input) return { status: 'withheld' }
  const task = snapshot(input), plan = planBranch(task)
  if (!plan) return { status: 'withheld' }
  const actions = operations(task, plan)
  const { transact } = destination
  if (!transact) {
    try {
      const next = destination.observe ? inspect(task, actions, destination.observe(task, actions)) : 'inspect'
      if (next === 'withheld' || next === 'uncertain') return { status: next }
      return { status: 'supervised', plan, next }
    } catch { return { status: 'uncertain' } }
  }
  for (let i = 0; i <= actions.length; i++) {
    const verify = i === actions.length
    const action = actions[verify ? i - 1 : i]
    const result = commitEffect(effectFor(task, action), {
      transactEffect(effect, decide) {
        return transact.call(destination, task, effect, tx => decide({
          claims: tx.claims, nowMs: tx.nowMs, receipts: tx.receipts,
          access: accessFor(task, actions, tx, action, verify), write: () => tx.write(action),
        }))
      },
    })
    if (typeof result === 'string') return { status: result === 'uncertain' ? 'uncertain' : 'withheld' }
  }
  return { status: 'confirmed', plan }
}
