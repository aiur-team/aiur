import { createHash } from 'node:crypto'
import { isAbsolute, resolve } from 'node:path'

type Edit = { path: string, content: string }
type Native = { name: string, version: string }
/** One component revision’s proposed file edits, native packages and verification steps. */
export type Contribution = {
  id: string, revision: string, edits: readonly Edit[], native: readonly Native[], verify: readonly string[]
}
type FileState = { hash: string, managedHash?: string }
type Installed = { version: string, pinned?: boolean, updater?: string, compatible: boolean }
type Scope = 'project' | 'inherit'

/** Trusted project root, verified contributions, local file observations and package compatibility. Null means absent. Missing means unknown. */
export type Inventory = {
  root: string, selected: readonly string[], scope?: Scope
  manifests: readonly Contribution[]
  origins: readonly { scope: 'project' | 'global', root?: string, revision: string }[]
  files: Readonly<Record<string, FileState | null>>
  installed: Readonly<Record<string, Installed | null>>
  baseDigest: string
}

function hash(content: string) {
  return createHash('sha256').update(content).digest('hex')
}

const validHash = (v: string) => /^[0-9a-f]{64}$/.test(v)
const named = (v: string) => typeof v === 'string' && v.trim() !== '' && v.isWellFormed()
const local = (path: string) => path.split('/').every(part =>
  /^[\w.-]+$/.test(part) && !part.endsWith('.') && part.toLowerCase() !== '.git')

/**
 * Preview setup without writing files or installing packages.
 * @param input - The host must resolve regular files within the project root and get compatibility from the package manager.
 * @returns A plan, a conflict or a request to choose the configuration scope.
 */
export function previewSetup(input: Inventory) {
  const { root, baseDigest, selected } = input
  if (!isAbsolute(root) || resolve(root) !== root || !selected.length || !validHash(baseDigest)) return 'conflict'
  const origins = input.origins.map(({ scope, root, revision }) => ({ scope, root, revision }))
  const mode: Scope = input.scope ?? 'inherit'
  if ((mode !== 'project' && mode !== 'inherit') ||
      origins.some(s => !named(s.revision) || (s.scope !== 'global' && (s.scope !== 'project' || s.root !== root)))) return 'conflict'
  if (mode !== 'project' && origins.some(s => s.scope === 'global' && s.root !== root)) return 'choose_scope'
  const scope = { root, mode, selected: [...new Set(selected)].sort() }
  const edits: (Edit & { baseHash: string | null })[] = [], nativeSteps: Native[] = [], verify: string[] = []
  const manifests: [string, string][] = []
  const paths = new Set<string>(), folders = new Set<string>(), packages = new Set<string>()
  const deferred: { name: string, reason: string }[] = []
  for (const id of scope.selected) {
    const matches = input.manifests.filter(m => m.id === id)
    if (!named(id) || matches.length !== 1) return 'conflict'
    const contribution = matches[0]
    const revision = contribution.revision
    if (!named(revision)) return 'conflict'
    manifests.push([id, revision])
    const pendingEdits: typeof edits = [], pendingInstalls: Native[] = []
    const heldBefore = deferred.length
    for (const { path, content } of contribution.edits) {
      const key = path.toLowerCase()
      if (!local(path) || paths.has(key) || folders.has(key) || !Object.hasOwn(input.files, path)) return 'conflict'
      for (let pos = key.indexOf('/'); pos !== -1; pos = key.indexOf('/', pos + 1)) {
        const parent = key.slice(0, pos)
        if (paths.has(parent)) return 'conflict'
        folders.add(parent)
      }
      paths.add(key)
      const file = input.files[path]
      if (file !== null) {
        if (!file || !validHash(file.hash)) return 'conflict'
        if (file.hash === hash(content)) continue
        if (file.managedHash !== file.hash) return 'conflict'
      }
      pendingEdits.push({ path, content, baseHash: file?.hash ?? null })
    }
    for (const { name, version } of contribution.native) {
      if (!named(name) || !named(version) || packages.has(name) || !Object.hasOwn(input.installed, name)) return 'conflict'
      packages.add(name)
      const state = input.installed[name]
      if (state !== null) {
        if (!state) return 'conflict'
        const { version: current, compatible, pinned, updater } = state
        if (!named(current)) return 'conflict'
        if (current === version && compatible === true) continue
        const reason = pinned ? 'pinned' : compatible !== true ? 'review' : updater
        if (reason) { deferred.push({ name, reason }); continue }
      }
      pendingInstalls.push({ name, version })
    }
    // Never propose new settings for a version the project cannot install.
    if (heldBefore !== deferred.length) continue
    edits.push(...pendingEdits)
    nativeSteps.push(...pendingInstalls)
    verify.push(...contribution.verify)
  }
  const sources = origins.filter(s => mode === 'inherit' || s.scope === 'project')
  const plan = { scope, sources, manifests, baseDigest, edits, nativeSteps, verify, deferred }
  return { ...plan, planDigest: hash(JSON.stringify(plan)) }
}

/** Proposed changes, deferred packages and checks bound to the selected revisions by a plan digest. */
export type SetupPlan = Exclude<ReturnType<typeof previewSetup>, string>
