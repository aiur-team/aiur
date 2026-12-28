import { performance } from 'node:perf_hooks'

type Stage = 'verification' | 'selection' | 'wire' | 'types' | 'bash' | 'api' | 'repository'
  | 'models' | 'crates' | 'packages' | 'components'

/** Time one selected stage. A start without a result also identifies an interrupted run. */
export async function timed<T>(stage: Stage, task: () => T | Promise<T>): Promise<T> {
  const start = performance.now()
  console.log('ci-stage', JSON.stringify({ stage, status: 'started' }))
  let status = 'failed'
  try {
    const result = await task()
    status = 'passed'
    return result
  } finally {
    console.log('ci-stage', JSON.stringify({ stage, status, ms: Math.round(performance.now() - start) }))
  }
}
