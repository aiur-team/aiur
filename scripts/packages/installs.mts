import { availableParallelism } from 'node:os'

/** Prepare private consumer projects and check their contents in the caller's order. */
export async function checkConsumers<T>(projects: readonly T[], prepare: (project: T) => Promise<string>,
  check: (project: T, cwd: string) => void | Promise<void>, processors = availableParallelism()) {
  if (!Number.isSafeInteger(processors) || processors < 1) throw Error('Invalid processor count')
  const width = Math.min(3, processors)
  for (let i = 0; i < projects.length; i += width) {
    const batch = projects.slice(i, i + width)
    // A rejected install must not let the caller remove the tree under a sibling process.
    const results = await Promise.allSettled(batch.map(async project => prepare(project)))
    for (const result of results) if (result.status === 'rejected') throw result.reason
    for (const [index, result] of results.entries()) {
      if (result.status === 'fulfilled') await check(batch[index], result.value)
    }
  }
}
