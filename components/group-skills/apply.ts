import { diffTarget, type Diff, type Observed, type Receipt } from './diff.ts'

type Preview = Extract<Diff, { error?: undefined }>
type Move = { path: string, from: string | null, to: string | null }

/** One client’s file and receipt operations. Serialize updates and reject paths escaping through linked parents. */
export type Installer = {
  client: string
  read(path: string): Promise<Observed>
  // True when the bundle store still holds these bytes.
  has(sha256: string): Promise<boolean>
  // Replace one file only while it still holds from. null means absent. false
  // means nothing was written. When that is not certain, it must throw.
  // Omit it when the client cannot compare and replace in one step.
  swap?(move: Move): Promise<boolean>
  // True when this client's own log proves that it made this move in the update
  // that still has no receipt. Omit it when the client cannot tell.
  made?(move: Move): Promise<boolean>
  receipt(): Promise<Receipt | null>
  // Save next only while the stored receipt is still before.
  record(next: Receipt, before: Receipt | null): Promise<unknown>
}

/** An installation result that distinguishes refusal, recovery, missing receipts and verified success. */
export type Applied =
  | { status: 'applied', receipt: Receipt }
  // Nothing moved.
  | { status: 'refused', reason: NonNullable<Diff['error']> | 'previewChanged' | 'missingBundle' | 'manualAction', at: string[] }
  // Every file this update touched is back, except those in left. A person must
  // look at them. An edit to a file it never reached is not listed.
  | { status: 'restored', at: string[], left: string[] }
  // The new files are in place without a receipt. Run restorePlan, then try again.
  | { status: 'receiptNotSaved' }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const holds = (state: Observed, sha256: string | null) => sha256 === null ? state === 'absent' : typeof state === 'object' && state.sha256 === sha256
const movesOf = ({ stage, release }: Preview): Move[] => [
  ...stage.map(({ path, from, sha256 }) => ({ path, from, to: sha256 })),
  ...release.map(({ path, sha256 }) => ({ path, from: sha256, to: null }))]

// Someone else can write the same new bytes, so the bytes alone do not prove
// that this update wrote them. Without proof a file is only checked, not moved.
async function undo(moves: readonly Move[], installer: Installer, certain: ReadonlySet<Move> = new Set()) {
  const left: string[] = []
  for (const move of [...moves].reverse()) {
    const { path, from, to } = move
    try {
      if (certain.has(move) || await installer.made?.(move)) await installer.swap?.({ path, from: to, to: from })
      if (!holds(await installer.read(path), from)) left.push(path)
    } catch { left.push(path) }
  }
  return left.sort()
}

/**
 * Undo only changes attributable to an interrupted update while the previous receipt still matches.
 * @returns Paths still needing inspection, or a refusal if the client or receipt changed.
 */
export async function restorePlan(input: { preview: Preview, before: Receipt | null }, installer: Installer) {
  const { preview, before } = structuredClone(input)
  if (preview.client !== installer.client) return 'otherClient'
  if (!same(await installer.receipt(), before)) return 'receiptChanged'
  return { left: await undo(movesOf(preview), installer) }
}

/**
 * Recheck an approved preview, apply the changes and verify the resulting files and receipt.
 * @param input - Save the exact approved preview and prior receipt before calling.
 * @returns If the receipt cannot be confirmed, recover the saved plan before retrying.
 */
export async function applyPlan(input:
  { preview: Preview, desired: Parameters<typeof diffTarget>[0]['desired'] }, installer: Installer): Promise<Applied> {
  // A private copy, so a change by the caller cannot reach the receipt.
  const { preview, desired } = structuredClone(input)
  const { client } = installer, before = structuredClone(await installer.receipt()), files = new Map<string, Observed>()
  for (const { path } of [...desired, ...before?.files ?? []]) if (!files.has(path)) files.set(path, await installer.read(path))
  // Compare again with what is there now. Use this result, not the saved one.
  const now = diffTarget({ client, desired, installed: before, target: { client, files } })
  if (now.error) return { status: 'refused', reason: now.error, at: now.at }
  if (!same(now, preview)) return { status: 'refused', reason: 'previewChanged', at: [] }

  const moves = movesOf(now), paths = moves.map(({ path }) => path)
  // The plan also relies on matching user copies. Check them again without
  // claiming them or requiring an existing local edit to match the bundle.
  const matched = desired.filter(({ path, sha256 }) => holds(files.get(path)!, sha256))
  if (moves.length && !installer.swap) return { status: 'refused', reason: 'manualAction', at: paths }
  const missing: string[] = []
  // The old bytes are needed to go back, so check them before the first move.
  for (const { path, from, to } of moves) {
    for (const sha256 of [from, to]) if (sha256 !== null && !await installer.has(sha256)) missing.push(path)
  }
  if (missing.length) return { status: 'refused', reason: 'missingBundle', at: missing }

  const moved = new Set<Move>()
  for (const move of moves) {
    const done = await installer.swap!(move).catch(() => undefined)
    // A refusal wrote nothing. A lost reply may have, so undo looks at it too.
    if (!done) return { status: 'restored', at: [move.path], left: await undo(done === false ? [...moved] : [...moved, move], installer, moved) }
    moved.add(move)
  }
  const wrong: string[] = []
  for (const { path, to } of [...moves, ...matched.map(({ path, sha256 }) => ({ path, to: sha256 }))]) {
    if (!holds(await installer.read(path).catch(() => 'other' as const), to)) wrong.push(path)
  }
  if (wrong.length) return { status: 'restored', at: wrong, left: await undo(moves, installer, moved) }

  // An edited file keeps its earlier record while that version is still wanted,
  // so a later update sees the edit. Any other retained file stays unowned.
  const verified = new Set([...now.stage, ...now.keep].map(({ path }) => path)), wanted = new Map(desired.map(({ path, sha256 }) => [path, sha256]))
  const receipt: Receipt = { client, files: [...desired.filter(({ path }) => verified.has(path)),
    ...(before?.files ?? []).filter(({ path, sha256 }) => wanted.get(path) === sha256 && !verified.has(path))] }
  await installer.record(structuredClone(receipt), before).catch(() => undefined)
  // Another installer may own these bytes now, so do not undo them here.
  return same(await installer.receipt().catch(() => null), receipt) ? { status: 'applied', receipt } : { status: 'receiptNotSaved' }
}
