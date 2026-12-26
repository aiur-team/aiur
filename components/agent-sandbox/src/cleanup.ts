// Names one worker tree on one boot and the capacity grant it occupies.
export type Tree = { host: string, boot: string, grant: string, binding: string }
export type TreeState = Tree & {
  members: number // every live process in the tree, not just the parent
  sealed: boolean // the host prevents any new process from joining
}
export interface Host {
  // Ask the host to end this tree and admit no new children. Safe to repeat.
  stop(tree: Tree): Promise<void>
  // Read the tree from the host itself. Return null if it cannot be read.
  observe(tree: Tree): Promise<TreeState | null>
}
export interface Capacity {
  // Return the saved release for this exact tree, or null if the owner confirms there is none.
  released(tree: Tree): Promise<Tree | null>
  // Release the grant once for this exact tree and return the saved release.
  // Repeating the same tree must return the same release without freeing anything else.
  release(tree: Tree): Promise<Tree>
}
export type Cleanup =
  | { kind: 'observed', host: string, boot: string, binding: string, treeEmpty: boolean, released: boolean }
  // The slot stays reserved. Nobody may reuse it on this answer.
  | { kind: 'cleanupUnknown', binding: string }

const parts = ['host', 'boot', 'grant', 'binding'] as const
const same = (a: Tree, b: Tree | null) => parts.every(part => a[part] === b?.[part])

// End one worker tree and free its slot. Call it again with the same tree until released is true.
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
