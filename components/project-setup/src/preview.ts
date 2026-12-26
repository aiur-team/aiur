import { createHash } from 'node:crypto'
import { isAbsolute, resolve } from 'node:path'

type Edit = { path: string, content: string }
type Native = { name: string, version: string }
export type Contribution = {
  id: string, revision: string, edits: readonly Edit[], native: readonly Native[], verify: readonly string[]
}
type FileState = { hash: string, managedHash?: string }
type Installed = { version: string, pinned?: boolean, updater?: string, compatible: boolean }
type Scope = 'project' | 'inherit'

// A trusted host resolves the canonical root, verifies the selected contributions
// and reads the files as regular files within it. null means observed absent.
// Missing entries are unknown. The package manager owns version compatibility.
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
const local = (path: string) => path.split('/').every(part =>
  /^[\w.-]+$/.test(part) && !part.endsWith('.') && part.toLowerCase() !== '.git')

export function previewSetup(input: Inventory) {
  const { root, origins, baseDigest } = input
  if (!isAbsolute(root) || resolve(root) !== root || !input.selected.length || !validHash(baseDigest)) return 'conflict'
  const mode: Scope = input.scope ?? 'inherit'
  if ((mode !== 'project' && mode !== 'inherit') ||
      origins.some(s => !s.revision || (s.scope !== 'global' && (s.scope !== 'project' || s.root !== root)))) return 'conflict'
  if (mode !== 'project' && origins.some(s => s.scope === 'global' && s.root !== root)) return 'choose_scope'
  const scope = { root, mode, selected: [...new Set(input.selected)].sort() }
  const edits: (Edit & { baseHash: string | null })[] = [], nativeSteps: Native[] = [], verify: string[] = []
  const manifests: [string, string][] = []
  const paths = new Set<string>(), packages = new Set<string>()
  const deferred: { name: string, reason: string }[] = []
  for (const id of scope.selected) {
    const matches = input.manifests.filter(m => m.id === id)
    if (!id || matches.length !== 1 || !matches[0].revision) return 'conflict'
    const contribution = matches[0]
    manifests.push([id, contribution.revision])
    const pendingEdits: typeof edits = [], pendingInstalls: Native[] = []
    const heldBefore = deferred.length
    for (const { path, content } of contribution.edits) {
      const key = path.toLowerCase()
      if (!local(path) || paths.has(key) || !Object.hasOwn(input.files, path)) return 'conflict'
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
      if (!name || !version || packages.has(name) || !Object.hasOwn(input.installed, name)) return 'conflict'
      packages.add(name)
      const state = input.installed[name]
      if (state !== null) {
        if (!state?.version) return 'conflict'
        if (state.version === version) continue
        const reason = state.pinned ? 'pinned' : state.compatible !== true ? 'review' : state.updater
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
    .map(({ scope, root, revision }) => ({ scope, root, revision }))
  const plan = { scope, sources, manifests, baseDigest, edits, nativeSteps, verify, deferred }
  return { ...plan, planDigest: hash(JSON.stringify(plan)) }
}

export type SetupPlan = Exclude<ReturnType<typeof previewSetup>, string>
