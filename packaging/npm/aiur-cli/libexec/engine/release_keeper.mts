import { spawnSync } from 'node:child_process'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'
import { setTimeout } from 'node:timers/promises'

type ReleasePolicy = {
  windows: number[]
  proof_timeout_seconds: number
  busy_hook?: string | null
}

type Swap = { sha: string; previous: string; stage: string; handoff: string; deferredTimeout?: number }
type Attempts = { day?: string; hours: number[]; rejected?: string; decisionPending?: boolean; swap?: Swap }

export function policy(value: Partial<ReleasePolicy> | undefined): ReleasePolicy {
  if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value))) {
    throw new Error('release must be a mapping')
  }
  const { windows = [0, 12], proof_timeout_seconds = 300, busy_hook } = value ?? {}
  if (!Array.isArray(windows) || windows.length > 2 ||
      windows.some(hour => !Number.isInteger(hour) || hour < 0 || hour > 23) ||
      new Set(windows).size !== windows.length) {
    throw new Error('release.windows must contain up to two distinct UTC hours (0–23)')
  }
  if (!Number.isInteger(proof_timeout_seconds) || proof_timeout_seconds < 1 || proof_timeout_seconds > 900) {
    throw new Error('release.proof_timeout_seconds must be an integer from 1 to 900')
  }
  if (busy_hook != null && (typeof busy_hook !== 'string' || !busy_hook.startsWith('/'))) {
    throw new Error('release.busy_hook must be an absolute executable path')
  }
  return { windows, proof_timeout_seconds, busy_hook }
}

function readAttempts(path: string): Attempts {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { hours: [] }
    throw error
  }
}

function saveAttempts(path: string, attempts: Attempts) {
  writeFileSync(path + '.tmp', JSON.stringify(attempts), { mode: 0o600 })
  renameSync(path + '.tmp', path)
}

// Called while the launcher holds the staged restart lock.
export function admit(path: string, config: ReleasePolicy, sha: string, urgent: boolean, reserve: boolean, now: Date) {
  const attempts = readAttempts(path)
  if (sha === attempts.rejected) return 'this candidate already failed dispatch proof'

  const day = now.toISOString().slice(0, 10)
  const hour = now.getUTCHours()
  const hours = attempts.day === day ? attempts.hours : []
  if (!urgent && (!config.windows.includes(hour) || hours.includes(hour) || hours.length >= 2)) {
    return 'waiting for the next routine upgrade window'
  }
  if (config.busy_hook) {
    const hook = spawnSync(config.busy_hook, [], { stdio: 'ignore', timeout: 10_000, killSignal: 'SIGKILL' })
    if (hook.status !== 0) return 'the busy hook deferred the upgrade'
  }

  if (reserve && !urgent) saveAttempts(path, { ...attempts, day, hours: [...hours, hour] })
  return null
}

export async function awaitDispatch(path: string, sha: string, timeoutMs: number) {
  const deadline = performance.now() + timeoutMs
  do {
    try {
      if (readFileSync(path, 'utf8').trim() === sha) return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    await setTimeout(Math.max(0, Math.min(250, deadline - performance.now())))
  } while (performance.now() < deadline)
  return false
}

async function main([action, ...args]: string[]) {
  if (action === 'await') {
    const [path, sha, timeout] = args
    return (await awaitDispatch(path, sha, Number(timeout) * 1000)) ? 0 : 1
  }
  const [path] = args
  if (action === 'begin-swap') {
    const [, sha, previous, stage, handoff] = args
    saveAttempts(path, { ...readAttempts(path), swap: { sha, previous, stage, handoff } })
    return 0
  }
  if (action === 'pending-swap') {
    const swap = readAttempts(path).swap
    if (swap) console.log([swap.sha, swap.previous, swap.stage, swap.handoff, swap.deferredTimeout].filter(value => value !== undefined).join(' '))
    return 0
  }
  if (action === 'defer-swap') {
    const attempts = readAttempts(path)
    const timeout = Number(args[1])
    if (!attempts.swap || !Number.isInteger(timeout) || timeout < 1 || timeout > 900) throw new Error('invalid deferred swap')
    saveAttempts(path, { ...attempts, swap: { ...attempts.swap, deferredTimeout: timeout } })
    return 0
  }
  if (action === 'end-swap') {
    const attempts = readAttempts(path)
    const [, rejected] = args
    delete attempts.swap
    if (rejected) {
      attempts.rejected = rejected
      attempts.decisionPending = true
    }
    saveAttempts(path, attempts)
    return 0
  }
  if (action === 'pending-decision') {
    const attempts = readAttempts(path)
    if (attempts.decisionPending) console.log(attempts.rejected)
    return 0
  }
  if (action === 'decision-delivered') {
    saveAttempts(path, { ...readAttempts(path), decisionPending: false })
    return 0
  }
  if (action === 'admit') {
    const [path, sha, urgent, reserve, rawPolicy] = args
    const config = policy(JSON.parse(rawPolicy))
    const deferred = admit(path, config, sha, urgent === '1', reserve === '1', new Date())
    if (deferred) {
      console.error('aiur release keeper: ' + deferred)
      return 3
    }
    console.log(config.proof_timeout_seconds)
    return 0
  }
  throw new Error('unknown release keeper action')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main(process.argv.slice(2))
  } catch (error) {
    console.error('aiur release keeper:', (error as Error).message)
    process.exitCode = 1
  }
}
