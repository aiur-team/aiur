/** A machine start. A grant for another instance of the same gateway, or for an earlier boot, is another target. */
export type ActionTarget = { gateway: string, instance: string, boot: string }
/** Upper limits of one job. The target has to enforce them. */
export type JobLimits = { cpuMillis: number, memoryBytes: number, diskBytes: number, pids: number, seconds: number }
/** One exact version of an action, approved by the project that owns its implementation. viewport is the largest picture. */
export type ActionRecipe = { project: string, action: 'preview.capture', revision: string, viewport: { width: number, height: number }, needs: JobLimits }
/** What a caller asks for. A field that is not listed here is refused, so nobody can believe that it had an effect. */
export type ActionRequest = { project: string, target: ActionTarget, action: string, recipeRevision: string, buildDigest: string, inputs: unknown }
/**
 * Facts of the target, read by its owner for this request. target is the identity that was verified now. grants are those of this caller.
 * An offered capability is no grant. ceiling is the most that one job may use, and null when nobody knows.
 */
export type ActionHost = {
  target: ActionTarget, grants: readonly { project: string, action: string, target: ActionTarget }[]
  recipes: readonly ActionRecipe[], builds: readonly { project: string, digest: string }[], ceiling: JobLimits | null
}
/** The whole input of one job. It names an approved recipe and carries no command, path or environment. */
export type ActionJob = Readonly<{
  project: string, target: Readonly<ActionTarget>, action: 'preview.capture', major: 1, recipeRevision: string, buildDigest: string
  inputs: Readonly<{ width: number, height: number }>, limits: Readonly<JobLimits>
}>

function freeze<T extends object>(value: T): T {
  for (const part of Object.values(value)) if (typeof part === 'object') freeze(part)
  return Object.freeze(value)
}

/** The operation for a gateway offer or a tool list, frozen at every level. The size limits are part of each recipe, because this schema cannot say them. A completed job alone has a result. */
export const previewCapture = freeze({
  owner: 'host-actions', operation: 'preview.capture', major: 1, effect: 'execute',
  inputSchema: { type: 'object', properties: { width: { type: 'integer' }, height: { type: 'integer' } }, required: ['width', 'height'], additionalProperties: false },
  resultSchema: { type: 'object', properties: { jobId: { type: 'string' }, exitCode: { type: 'integer' },
    artifacts: { type: 'array', items: { type: 'object', properties: { ref: { type: 'string' }, digest: { type: 'string' } }, required: ['ref', 'digest'], additionalProperties: false } } },
  required: ['jobId', 'exitCode', 'artifacts'], additionalProperties: false },
  errorCodes: ['denied', 'invalid'],
  examples: [{ input: { width: 640, height: 480 }, result: { jobId: 'job-1', exitCode: 0, artifacts: [{ ref: 'preview.png', digest: 'sha256:' + 'a'.repeat(64) }] } }, { input: { width: 640, height: 480 }, error: 'denied' }],
} as const)

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const size = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
const limits = ['cpuMillis', 'memoryBytes', 'diskBytes', 'pids', 'seconds'] as const
const sameTarget = (a: ActionTarget, b: ActionTarget) => (['gateway', 'instance', 'boot'] as const).every(name => text(a[name]) && a[name] === b[name])
/** Exactly these fields, also when one of them is hidden from a normal listing. */
const only = (value: unknown, names: readonly string[]): value is Record<string, unknown> => typeof value === 'object' && value !== null &&
  Reflect.ownKeys(value).length === names.length && names.every(name => Object.hasOwn(value, name))

/**
 * Turn one request into the full input of a job, or into no job. Nothing is made smaller, raised or guessed to let it fit. This starts and reserves nothing.
 * @returns A frozen job. `denied` comes before every other answer and says nothing about actions or builds. `invalid` names the first part that does not hold.
 * Check the grant and the boot again in the step that reserves the job.
 */
export function resolveAction(request: ActionRequest, host: ActionHost): ActionJob | 'denied' | { invalid: 'request' | 'target' | 'action' | 'recipe' | 'build' | 'inputs' | 'limits' } {
  const { project, target, action, recipeRevision, buildDigest, inputs } = request ?? {} as ActionRequest
  if (!text(project) || !target || !host.grants.some(grant => grant.project === project && grant.action === action && sameTarget(grant.target, target))) return 'denied'
  if (!only(request, ['project', 'target', 'action', 'recipeRevision', 'buildDigest', 'inputs']) || !only(target, ['gateway', 'instance', 'boot'])) return { invalid: 'request' }
  if (!sameTarget(host.target, target)) return { invalid: 'target' }
  if (action !== previewCapture.operation) return { invalid: 'action' }

  const found = host.recipes.filter(recipe => recipe.project === project && recipe.action === action && recipe.revision === recipeRevision), [recipe] = found
  // Two recipes with one revision are not pinned, and a job without all its limits is not bounded.
  if (found.length !== 1 || !text(recipeRevision) || !size(recipe.viewport.width) || !size(recipe.viewport.height) || !limits.every(name => size(recipe.needs[name]))) return { invalid: 'recipe' }
  if (!text(buildDigest) || !/^sha256:[0-9a-f]{64}$/.test(buildDigest) || !host.builds.some(build => build.project === project && build.digest === buildDigest)) return { invalid: 'build' }
  if (!only(inputs, ['width', 'height'])) return { invalid: 'inputs' }
  const { width, height } = inputs
  if (!size(width) || !size(height) || width > recipe.viewport.width || height > recipe.viewport.height) return { invalid: 'inputs' }
  const { ceiling } = host
  if (!ceiling || !limits.every(name => size(ceiling[name]) && recipe.needs[name] <= ceiling[name])) return { invalid: 'limits' }

  const { gateway, instance, boot } = host.target, { cpuMillis, memoryBytes, diskBytes, pids, seconds } = recipe.needs
  return Object.freeze({ project, target: Object.freeze({ gateway, instance, boot }), action, major: previewCapture.major, recipeRevision, buildDigest,
    inputs: Object.freeze({ width, height }), limits: Object.freeze({ cpuMillis, memoryBytes, diskBytes, pids, seconds }) })
}
