import { performance } from 'node:perf_hooks'

type Stage = 'verification' | 'selection' | 'wire' | 'types' | 'bash' | 'api' | 'repository'
  | 'models' | 'crates' | 'packages' | 'components'

// A synchronous child can block Node while an earlier, large selection is still queued on the CI pipe.
function record(stage: Stage, status: string, ms?: number) {
  const line = 'ci-stage ' + JSON.stringify({ stage, status, ms }) + '\n'
  return new Promise<void>((resolve, reject) => {
    process.stdout.write(line, error => error ? reject(error) : resolve())
  })
}

/** Time one selected stage. A start without a result also identifies an interrupted run. */
export async function timed<T>(stage: Stage, task: () => T | Promise<T>): Promise<T> {
  await record(stage, 'started')
  const start = performance.now()
  let status = 'failed'
  try {
    const result = await task()
    status = 'passed'
    return result
  } finally {
    await record(stage, status, Math.round(performance.now() - start))
  }
}
