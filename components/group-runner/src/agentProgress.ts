import type { Binding, Milestone } from './session.ts'

type Scope = { project: string, actor: string | object, grant: string | object }
type Worker = { binding: Pick<Binding, 'attempt' | 'generation'>, milestone(update: Milestone): boolean }

const identity = { owner: 'group-runner', operation: 'agent.progress', major: 1 } as const
const text = { type: 'string' }
const options = { percent: text, step: text, key: text }

/** Optional BO-04 contribution for reporting a voluntary milestone. Help needs no session. */
export const agentProgress = {
  ...identity, effect: 'change',
  inputSchema: { type: 'object', properties: options, required: Object.keys(options), additionalProperties: false },
  resultSchema: { type: 'object', properties: { key: text }, required: ['key'], additionalProperties: false },
  errorCodes: ['invalid', 'denied', 'refused', 'uncertain'],
  examples: [
    { input: { percent: '60', step: 'testing', key: 'p7' }, result: { key: 'p7' } },
    { input: { percent: 'unknown', step: 'waiting', key: 'p8' }, result: { key: 'p8' } },
  ],
  cli: {
    path: ['agent', 'progress'], options, entryRef: 'runner/progress',
    help: 'Report your current step and 0–100 or unknown. Completion stays separate.',
    example: 'aiur agent progress --percent 60 --step testing --key p7',
  },
} as const

/**
 * Bind one worker's existing local callback. Give each worker its own scope object.
 * @param scope - Reuse this exact trusted context for CLI or SDK calls. Keep grant checks in openSession.
 * @param worker - Pass the worker supplied to the provider, or the attempt binding and ready handle's milestone.
 * @returns A lazy owner. A receipt acknowledges the estimate only. Recover a lost reply with the same key and input.
 */
export function bindAgentProgress<S extends Scope>(scope: S, worker: Worker) {
  const { project, actor, grant } = scope
  const { binding, milestone } = worker
  const { attempt, generation } = binding
  const current = (caller: S) => caller === scope && !!project?.trim() && !!actor && !!grant &&
    caller.project === project && caller.actor === actor && caller.grant === grant &&
    worker.binding === binding && worker.milestone === milestone &&
    binding.attempt === attempt && binding.generation === generation
  return {
    ...identity,
    /** Select the local operation without opening or resuming a session. */
    async load() {
      const { command } = await import('./milestoneCommand.ts')
      return { ...identity, id: identity.operation, ...command(current, attempt, milestone) }
    },
  }
}
