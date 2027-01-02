import { createHash } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { plan } from './plan.mts'

type Selection = ReturnType<typeof plan>
type Work = Exclude<keyof Selection, 'full' | 'reasons'>

/** The parts of a full run. They run at the same time. */
const parts = ['part_a', 'part_b', 'part_c'] as const
/** Each job of a hosted run with the jobs that it waits for. `verify` comes last, and its check is called `V1 verification`. */
const needs = { select: [], part_a: ['select'], part_b: ['select'], part_c: ['select'], verify: ['select', ...parts] } as const
export type Group = keyof typeof needs
export const isGroup = (name: string | undefined): name is Group => !!name && Object.hasOwn(needs, name)

/** The one part that does each kind of work in a full run. `halves` gives every second component file to `part_b` and the others to `part_c`. */
const owners = {
  wire: 'part_a', types: 'part_a', bash: 'part_a', api: 'part_a', apiTools: 'part_a', apiIndex: 'part_a', checks: 'part_a', crates: 'part_a',
  packages: 'part_a', unpacked: 'part_a', models: 'part_c', tests: 'halves',
} satisfies Record<Work, Group | 'halves'>
// These describe a selection and start nothing.
const facts = ['full', 'reasons', 'base', 'changed']

/** Keep this group's part of a full selection. Work without an owner stops the run, so that it cannot stay out of every part. */
export function divide<T extends Selection>(selection: T, group: Group): T {
  const part: Record<string, unknown> = { ...selection }
  for (const [name, value] of Object.entries(selection)) {
    if (facts.includes(name)) continue
    if (!Object.hasOwn(owners, name)) throw Error('No CI group does ' + name)
    const owner = owners[name as Work]
    if (owner === 'halves') part[name] = (value as string[]).filter((_, i) => group === (i % 2 ? 'part_b' : 'part_c'))
    else if (owner !== group) part[name] = Array.isArray(value) ? [] : false
  }
  return part as T
}

/** The component tests and repository checks in this checkout, read without the planner and the runner. Both could miss the same file. */
export function onDisk() {
  const files = (dir: string, recursive: boolean) => readdirSync(dir, { recursive, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)).filter(path => !path.includes('/node_modules/'))
  return {
    tests: files('components', true).filter(path => /\.test\.m?ts$/.test(path) || /\/test\/.+\.spec\.m?ts$/.test(path)),
    checks: [...files('checks', false).filter(path => path.endsWith('.test.mjs')), ...['scripts', 'scripts/ci'].flatMap(dir => files(dir, false)).filter(path => path.endsWith('.test.mts'))],
  }
}

/** Throw unless the parts of a full run together do each piece of it once, with every test file on disk. */
export function covers(selection: Selection, disk: ReturnType<typeof onDisk>, done = parts.map(name => divide(selection, name))) {
  for (const [name, value] of Object.entries({ ...selection, ...disk })) {
    if (facts.includes(name)) continue
    const all = done.flatMap<unknown>(part => part[name as Work] || []), wanted: unknown[] = Array.isArray(value) ? value : value ? [true] : []
    const wrong = [...wanted.filter(row => !all.includes(row)), ...all.filter((row, i) => !wanted.includes(row) || all.indexOf(row) !== i)]
    if (wrong.length) throw Error('Not exactly once in a full run, ' + name + ': ' + wrong.join(', '))
  }
}

/** The tested commit, and the hosted run with its attempt. */
type At = { commit: string, run: string }

/** What a job proves when it ends. The digest covers the whole selection: its base, its reason, the API index and every list. */
export const receipt = ({ commit, run }: At, group: Group, selection: Selection) =>
  [run, commit, group, selection.full ? 'full' : 'focused', createHash('sha256').update(JSON.stringify(selection)).digest('hex')].join(':')

/**
 * Return what this job does of the selection that it made itself, if anything. It throws unless every job before it agrees and has done its
 * part in this attempt. GitHub keeps the result of a job that it does not run again, and such an older success never counts.
 * @param jobs - GitHub's `needs` context: the result and the outputs of each job before this one.
 */
export function share<T extends Selection>(at: At, group: Group, selection: T, jobs: unknown): T | undefined {
  const seen = (jobs ?? {}) as Record<string, { result?: unknown, outputs?: { receipt?: unknown } } | undefined>
  if (Object.keys(seen).sort().join() !== [...needs[group]].sort().join()) throw Error('Expected the results of ' + (needs[group].join(', ') || 'no job'))
  for (const name of needs[group]) {
    const job = seen[name], wrong = (problem: string) => Error(name + ' ' + problem + '. Use Re-run all jobs.')
    if (name !== 'select' && !selection.full) {
      if (job?.result !== 'skipped') throw wrong('ran for a focused selection')
    } else if (job?.result !== 'success') throw wrong('did not pass: ' + job?.result)
    else if (job.outputs?.receipt !== receipt(at, name, selection)) throw wrong('has no receipt from this attempt for this commit and selection')
  }
  if (group === 'select') return
  if (selection.full) return group === 'verify' ? undefined : divide(selection, group)
  if (group !== 'verify') throw Error('A focused selection stays in one job')
  return selection
}
