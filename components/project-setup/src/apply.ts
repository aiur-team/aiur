import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { previewSetup, type Inventory, type SetupPlan } from './preview.ts'

type Native = SetupPlan['nativeSteps'][number]
type Edit = SetupPlan['edits'][number]
type Guard = { root: string, baseDigest: string, planDigest: string }
type Reply<T> = T | Promise<T>

/**
 * Trusted project adapters. Serialize each change with a fresh check of access and the guard.
 * The guard identifies the current root, base and remaining preview. Refuse any mismatch.
 * Never follow linked paths out of the project. A thrown error or false result stops the sequence.
 */
export type SetupHost = {
  /**
   * Read the current target independently of the supplied plan. Recompute baseDigest over host,
   * origin, lock, artifact digests, grants and lifecycle scripts. Report only verified installations.
   */
  read(): Reply<Inventory>
  /** Delegate the single approved version to the native owner. */
  install?(step: Native, guard: Guard): Reply<boolean>
  /** Ask the selected skill or configuration owner to replace only the exact base hash. */
  edit?(step: Edit, guard: Guard): Reply<boolean>
  /** Check approved postconditions by name, read-only. Never execute labels as commands. */
  verify?(checks: readonly string[], guard: Guard): Reply<boolean>
}

type Step = Native | Edit
type Completed = ({ kind: 'native' } & Native) | { kind: 'edit', path: string }
type Result = 'applied' | 'stale' | { status: 'partial', completedSteps: Completed[] }

const digest = (content: string) => createHash('sha256').update(content).digest('hex')

function reviewed(plan: SetupPlan, approvedDigest: string) {
  try {
    const saved = structuredClone(plan)
    // previewSetup hashes its JSON payload before appending planDigest. Reject an altered
    // payload before asking even the read adapter to inspect a project.
    const { planDigest, ...payload } = saved
    if (planDigest === approvedDigest && digest(JSON.stringify(payload)) === approvedDigest) return saved
  } catch {
    return undefined
  }
}

async function observe(host: SetupHost) {
  try {
    const inventory = structuredClone(await host.read())
    const plan = previewSetup(inventory)
    return { inventory, plan: typeof plan === 'object' ? plan : undefined }
  } catch {
    return undefined
  }
}

function guard(plan: SetupPlan): Guard {
  return { root: plan.scope.root, baseDigest: plan.baseDigest, planDigest: plan.planDigest }
}

function confirmed(step: Step, inventory: Inventory) {
  if ('path' in step) return inventory.files?.[step.path]?.hash === digest(step.content)
  const installed = inventory.installed?.[step.name]
  return installed?.compatible === true && installed.version === step.version
}

/**
 * Apply only the reviewed setup steps, checking the remaining preview after each one.
 * @param plan - The saved successful preview with its original JSON key order.
 * @param approvedDigest - The owner's independent approval of that exact plan.
 * @param host - Adapters bound to the current project and authenticated caller.
 * @returns Stale before any write if approval no longer matches. Partial lists only attempted
 * steps confirmed by readback. A changed base, including a lock update, stops further writes.
 * Review a fresh preview before resuming. Deferred packages stay deferred.
 */
export async function applySetup(plan: SetupPlan, approvedDigest: string, host: SetupHost): Promise<Result> {
  const approved = reviewed(plan, approvedDigest)
  if (!approved) return 'stale'
  const initial = await observe(host)
  if (!initial?.plan || !isDeepStrictEqual(initial.plan, approved)) return 'stale'

  const attempted: Step[] = []
  const partial = (inventory?: Inventory): Result => {
    const completedSteps: Completed[] = []
    if (inventory?.root === approved.scope.root) {
      for (const step of attempted) {
        if (confirmed(step, inventory)) completedSteps.push('path' in step
          ? { kind: 'edit', path: step.path } : { kind: 'native', ...step })
      }
    }
    return { status: 'partial', completedSteps }
  }
  const { nativeSteps, edits, verify } = approved
  if ((nativeSteps.length && !host.install) || (edits.length && !host.edit) || (verify.length && !host.verify))
    return partial()

  let remaining = initial.plan
  for (const step of [...nativeSteps, ...edits]) {
    attempted.push(step)
    let ok = false
    try {
      ok = 'path' in step
        ? await host.edit!({ ...step }, guard(remaining))
        : await host.install!({ ...step }, guard(remaining))
    } catch {
      // A lost reply can follow a successful write. Read back before reporting progress.
    }
    const after = await observe(host)
    if (ok !== true || !after?.plan || !confirmed(step, after.inventory)) return partial(after?.inventory)
    if ('path' in step) edits.shift()
    else nativeSteps.shift()
    // Only the confirmed step may disappear. The rest of the approval still has to match.
    if (!isDeepStrictEqual(after.plan, { ...approved, planDigest: after.plan.planDigest })) return partial(after.inventory)
    remaining = after.plan
  }
  if (verify.length) {
    let ready = false
    try { ready = await host.verify!([...verify], guard(remaining)) } catch { /* Unverified. */ }
    const after = await observe(host)
    if (ready !== true || !isDeepStrictEqual(after?.plan, remaining)) return partial(after?.inventory)
  }
  return 'applied'
}
