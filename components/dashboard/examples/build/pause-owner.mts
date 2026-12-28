import { isDeepStrictEqual } from 'node:util'
import { projectAction, type ProjectInstance, type ProjectRegistry } from '../../../project-runtime/src/context.ts'
import { changeGeneration, type GenerationStore } from '../../../project-runtime/src/generation.ts'
import type { BuildStamp } from '../../src/build.ts'
import type { PauseClient } from '../../src/build-pause.ts'

type Owner = {
  target: PauseClient['target']
  current(): BuildStamp | null
  now(): number
  registry: ProjectRegistry
  inspect(scope: ProjectInstance): (ProjectInstance & { paused: boolean }) | undefined
  store?: GenerationStore
}

/**
 * In-process host example using Project Runtime's real selection, generation and receipt checks.
 * Bind the registry and admission lock to this viewer. The Build service instance is a separate ID.
 */
export function runtimePause(owner: Owner): PauseClient {
  const target = Object.freeze({ ...owner.target })
  const { host, project, instance, grantRevision } = target
  function live(stamp: BuildStamp) {
    const now = owner.now()
    return Number.isSafeInteger(now) && now >= 0 && Number.isSafeInteger(stamp.expiresAtMs) &&
      now < stamp.expiresAtMs && stamp.project === project && isDeepStrictEqual(owner.current(),stamp)
  }
  function guard(registry: ProjectRegistry, stamp: BuildStamp, signal?: AbortSignal): ProjectRegistry {
    return (name,action) => {
      const page = registry(name,action)
      if (name === host && page?.grantRevision === grantRevision && live(stamp) && !signal?.aborted) return page
    }
  }

  const read: PauseClient['read'] = () => {
    const current = owner.current()
    if (!current) return null
    const stamp = { ...current }
    const registry = guard(owner.registry,stamp)
    const selected = projectAction({ host, project, instance, action:'inspect' },registry,scope => {
      const row = owner.inspect(scope)
      const grants = (action:'pause'|'resume') => !!owner.store && projectAction({
        host, project, instance, action, key:'preview', expectedGeneration:scope.generation,
      },registry,()=>true) === true
      const pause = grants('pause'), resume = grants('resume')
      if (!row || typeof row.paused !== 'boolean' || !scope.receive(row,()=>{})) return null
      return { ...target, stamp, paused:row.paused, generation:scope.generation, pause, resume }
    })
    return typeof selected === 'string' ? null : selected
  }
  const change: PauseClient['change'] = async (input,signal) => {
    const { action, key, expectedGeneration } = input
    const stamp = { ...input.stamp }, store = owner.store
    if (!store || signal.aborted || !live(stamp) || input.host !== host || input.project !== project ||
        input.instance !== instance || input.grantRevision !== grantRevision ||
        (action !== 'pause' && action !== 'resume')) return 'denied'
    try {
      const result = changeGeneration({ host, project, instance, action, key, expectedGeneration }, {
        transact: (name,decide) => store.transact(name,tx => {
          if (tx.actor !== stamp.actor || !live(stamp) || signal.aborted) return 'denied'
          return decide({
            actor:tx.actor, registry:guard(tx.registry,stamp,signal),
            read:scope=>tx.read(scope), validate:()=>false,
            nextGeneration:scope=>tx.nextGeneration(scope), releaseUnused:scope=>tx.releaseUnused(scope),
          })
        }),
      })
      if (typeof result === 'string') return result === 'stale' ? 'stale' : 'denied'
      const row = read()
      if (signal.aborted || !row || !live(stamp) || row.generation !== result.current.generation ||
          row.paused !== result.current.paused) return 'uncertain'
      return { key, generation:row.generation, paused:row.paused }
    } catch { return 'uncertain' }
  }
  return { target, read, change:owner.store ? change : undefined }
}
