import { buildUsage, type UsageSample } from '../../components/vendor/v1/dashboard/src/build-usage.ts'
import type { BuildStamp } from '../../components/vendor/v1/dashboard/src/build.ts'

const minute = 60_000

// A fictional snapshot. GitHub's REST requests and GraphQL points have separate hourly limits.
export function exampleUsage(stamp: BuildStamp, at: number) {
  function quota(kind: string, usedPercent: number, remaining: number, age: number) {
    return {
      kind, usedPercent, observedMs: at - age * 1_000,
      resetMs: at + remaining * minute, freshness: 'fresh' as const,
    }
  }
  const accounts: UsageSample['accounts'] = [
    { type: 'api', provider: 'GitHub', alias: 'CI', windows: [
      quota('REST', 1_365 / 5_000 * 100, 38, 12),
      { ...quota('GQL', 2_110 / 5_000 * 100, 22, 35), limitId: 'GraphQL' },
    ] },
    { type: 'model', provider: 'Codex', alias: 'Build', windows: [
      quota('5h', 58, 103, 49), quota('7d', 34, 5_516, 49),
    ] },
    { type: 'model', provider: 'Claude', alias: 'Review', windows: [
      quota('5h', 17, 241, 74), quota('7d', 86, 1_768, 74),
    ] },
  ]
  return buildUsage(() => ({ stamp, expiresAtMs: stamp.expiresAtMs, accounts }))
}
