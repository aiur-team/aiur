import { createHash } from 'node:crypto'

type Target =
  | { kind: 'local', host: string, boot: string, grant: string }
  | { kind: 'hosted', service: string, tenantRef: string, projectRef: string,
      connectionRevision: string, isolationEvidence: string }

type Profile = {
  workspaceRef: string
  profileHash: string
  access: 'read' | 'workspace'
  network: 'none' | 'approved'
  memoryBytes?: string
  cpuMillis?: number
  deadlineMs: number
}

const controls = ['access', 'network', 'memoryBytes', 'cpuMillis', 'deadlineMs'] as const
type Control = typeof controls[number]

/**
 * Controls independently observed on the selected host. An advertised capability alone cannot authorize a
 * launch.
 */
export type Observation = {
  target: Target
  binding: string
  expiresAtMs: number
  effective: Profile
  enforcement: Partial<Record<Control, 'tree' | 'command' | 'cooperative'>>
  optional?: { memoryBytes?: boolean, cpuMillis?: boolean }
}

function identity(target: Target) {
  switch (target?.kind) {
    case 'local': return ['local', target.host, target.boot, target.grant]
    case 'hosted': return ['hosted', target.service, target.tenantRef, target.projectRef,
      target.connectionRevision, target.isolationEvidence]
    default: return []
  }
}

function present(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0
}

function valid(field: Control, value: unknown) {
  switch (field) {
    case 'access': return value === 'read' || value === 'workspace'
    case 'network': return value === 'none' || value === 'approved'
    case 'memoryBytes': return typeof value === 'string' && /^[1-9][0-9]*$/.test(value)
    case 'cpuMillis':
    case 'deadlineMs': return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
  }
}

/**
 * Match the requested controls to a fresh observation of the selected execution target.
 * Repeat on the host before startup. A match neither grants capacity nor starts a worker.
 */
export function prepare(request: Profile & { target: Target }, observed: Observation | null, nowMs: number) {
  const stale = { kind: 'stale' } as const
  if (!observed?.effective || !present(observed.binding)) {
    return { kind: 'unsupported', fields: ['binding'] } as const
  }

  const { effective, binding, expiresAtMs } = observed
  const target = identity(request.target)
  const actual = identity(observed.target)
  if (!target.length || !target.every((part, i) => present(part) && part === actual[i]) ||
      !present(request.workspaceRef) || request.workspaceRef !== effective.workspaceRef ||
      !present(request.profileHash) || request.profileHash !== effective.profileHash ||
      !Number.isSafeInteger(nowMs) || nowMs < 0 || !Number.isSafeInteger(expiresAtMs) ||
      expiresAtMs <= nowMs || request.deadlineMs <= nowMs) return stale

  // Exact settings avoid silently increasing rights or changing resource budgets.
  const fields = controls.filter(field => {
    if ((field === 'memoryBytes' || field === 'cpuMillis') &&
        request[field] === undefined && effective[field] === undefined) {
      return request.target.kind !== 'hosted' || observed.optional?.[field] !== true
    }
    return !valid(field, request[field]) || effective[field] !== request[field] ||
      observed.enforcement?.[field] !== 'tree'
  })
  if (fields.length) return { kind: 'unsupported', fields } as const

  const expiry = Math.min(expiresAtMs, effective.deadlineMs)
  const settings = [target, binding, effective.workspaceRef, effective.profileHash,
    ...controls.map(field => effective[field]), expiry]
  const effectiveHash = createHash('sha256').update(JSON.stringify(settings)).digest('hex')
  return { kind: 'bound', binding, effectiveHash, expiresAtMs: expiry } as const
}
