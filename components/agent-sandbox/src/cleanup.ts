/** Identify a worker tree and its capacity grant on one host boot. */
export type Tree = { host: string, boot: string, grant: string, binding: string }
/** Current process count and whether new members can still join the tree. */
export type TreeState = Tree & {
  members: number // every live process in the tree, not just the parent
  sealed: boolean // the host prevents any new process from joining
}
/** Stop the worker tree and independently check for surviving processes. */
export interface Host {
  /** Request shutdown and block new children. Repeated requests must be safe. */
  stop(tree: Tree): Promise<void>
  /** Read the host’s process count and seal, or return `null` if unavailable. */
  observe(tree: Tree): Promise<TreeState | null>
}
/** Look up and release capacity by the exact grant and worker tree. */
export interface Capacity {
  /** Read the release for this exact tree. Return `null` only on confirmed absence. */
  released(tree: Tree): Promise<Tree | null>
  /** Release the exact grant once and return the same receipt on retry. */
  release(tree: Tree): Promise<Tree>
}
/** Evidence that a tree is empty and its capacity released, or a reason to keep the slot reserved. */
export type Cleanup =
  | { kind: 'observed', host: string, boot: string, binding: string, treeEmpty: boolean, released: boolean }
  // The slot stays reserved. Nobody may reuse it on this answer.
  | { kind: 'cleanupUnknown', binding: string }

const parts = ['host', 'boot', 'grant', 'binding'] as const
const same = (a: Tree, b: Tree | null) => parts.every(part => a[part] === b?.[part])

/**
 * Stop one worker tree and release its grant only after confirming the tree is sealed and empty.
 * Retry with the same identity until release is confirmed. A stop reply alone cannot free capacity.
 */
export async function finish({ host, boot, grant, binding }: Tree, native: Host, capacity: Capacity): Promise<Cleanup> {
  const tree = { host, boot, grant, binding }
  const unknown = { kind: 'cleanupUnknown', binding } as const
  const observed = (treeEmpty: boolean, released: boolean) => ({ kind: 'observed', host, boot, binding, treeEmpty, released }) as const
  if (!parts.every(part => typeof tree[part] === 'string' && tree[part].trim())) return unknown

  // A saved release already proves this tree was empty, even if the host has forgotten it.
  // If the owner cannot answer, keep going and leave the release unconfirmed.
  const saved = await capacity.released(tree).catch(() => undefined)
  if (saved) return same(tree, saved) ? observed(true, true) : unknown

  // A failed stop request proves nothing. Only the host's own count matters.
  await native.stop(tree).catch(() => {})
  const state = await native.observe(tree).catch(() => null)
  if (!state || !same(tree, state) || !Number.isSafeInteger(state.members) || state.members < 0) return unknown
  if (state.members > 0 || state.sealed !== true) return observed(false, false)
  if (saved === undefined) return observed(true, false)

  // Empty and released are separate facts. A lost reply is settled by the next call.
  const receipt = await capacity.release(tree).catch(() => null)
  return observed(true, same(tree, receipt))
}
