import { createHash } from 'node:crypto'
import type { plan } from './plan.mts'

type Selection = ReturnType<typeof plan>
type Work = Exclude<keyof Selection, 'full' | 'reasons'>

/** Each job of a hosted run with the jobs that it waits for. `verify` comes last, and its check is called `V1 verification`. */
const needs = { select: [], early_a: ['select'], early_b: ['select'], verify: ['select', 'early_a', 'early_b'] } as const
export type Group = keyof typeof needs
export const isGroup = (name: string | undefined): name is Group => !!name && Object.hasOwn(needs, name)

/** The one group that does each part of a full selection. `halves` gives every second component file to `early_b` and the others to `verify`. */
const owners = {
  wire: 'early_a', types: 'early_a', bash: 'early_a', api: 'early_a', apiTools: 'early_a', apiIndex: 'early_a', checks: 'early_a', crates: 'early_a',
  packages: 'early_b', unpacked: 'early_b', models: 'verify', tests: 'halves',
} satisfies Record<Work, Group | 'halves'>
// These describe a selection and start nothing.
const facts = ['full', 'reasons', 'base', 'changed']

/** Keep this group's part of a full selection. A part without an owner stops the run, so that it cannot stay out of every group. */
export function divide<T extends Selection>(selection: T, group: Group): T {
  const part: Record<string, unknown> = { ...selection }
  for (const [name, value] of Object.entries(selection)) {
    if (facts.includes(name)) continue
    if (!Object.hasOwn(owners, name)) throw Error('No CI group does ' + name)
    const owner = owners[name as Work]
    if (owner === 'halves') part[name] = (value as string[]).filter((_, i) => group === (i % 2 ? 'verify' : 'early_b'))
    else if (owner !== group) part[name] = Array.isArray(value) ? [] : false
  }
  return part as T
}

/** What a job proves when it ends. The digest covers the whole selection: its base, its reason, the API index and every list. */
export const receipt = (commit: string, group: Group, selection: Selection) =>
  [commit, group, selection.full ? 'full' : 'focused', createHash('sha256').update(JSON.stringify(selection)).digest('hex')].join(':')

/**
 * Return this job's part of the selection that it made itself. It throws unless every job before it agrees and has done its part.
 * @param jobs - GitHub's `needs` context: the result and the outputs of each job before this one.
 */
export function share<T extends Selection>(commit: string, group: Group, selection: T, jobs: unknown): T | undefined {
  const seen = (jobs ?? {}) as Record<string, { result?: unknown, outputs?: { receipt?: unknown } } | undefined>
  if (Object.keys(seen).sort().join() !== [...needs[group]].sort().join()) throw Error('Expected the results of ' + (needs[group].join(', ') || 'no job'))
  for (const name of needs[group]) {
    const job = seen[name]
    if (name !== 'select' && !selection.full) {
      if (job?.result !== 'skipped') throw Error(name + ' ran for a focused selection. Re-run all jobs.')
    } else if (job?.result !== 'success') throw Error(name + ' did not pass: ' + job?.result)
    else if (job.outputs?.receipt !== receipt(commit, name, selection)) throw Error(name + ' has no receipt for this commit and selection. Re-run all jobs.')
  }
  if (group === 'select') return
  if (selection.full) return divide(selection, group)
  if (group !== 'verify') throw Error('A focused selection stays in one job')
  return selection
}
