import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { snapshot } from './owner.mts'
import type { FleetHost, FleetTable } from '../../../fleet-view/client/read.ts'
import type { UsageSample } from '../../src/build-usage.ts'
import type { FleetSample } from '../../src/build-fleet.ts'

/** @internal Load each owner from the isolated consumer's public ESM entry. */
export function panelOwners(root:string) {
  const consumer = createRequire(resolve(root,'package.json'))
  function installed(path:string) {
    const [owner,name] = path.split('/')
    const dir = resolve(root,'node_modules','@aiur',owner)
    const pkg = JSON.parse(readFileSync(join(dir,'package.json'),'utf8'))
    return consumer(join(dir,pkg.exports['./'+name].import))
  }
  const planning:typeof import('../../../build-activity-board/src/planning.ts') = installed('build-activity-board/planning')
  const { mergeReadings }:typeof import('../../../group-quota/accounts.ts') = installed('group-quota/accounts')
  const { readFleet }:typeof import('../../../fleet-view/client/read.ts') = installed('fleet-view/read')
  const { snapshot: run }:typeof import('../../../run-snapshots/src/snapshot.ts') = installed('run-snapshots/snapshot')
  return { planning, mergeReadings, run, readFleet }
}

type Sample = Awaited<ReturnType<typeof snapshot>>
type Owners = ReturnType<typeof panelOwners>
type Account = UsageSample['accounts'][number]

const windowFields = ({kind,limitId,observedMs,resetMs,usedPercent,freshness}:Account['windows'][number]) =>
  ({kind,limitId,observedMs,resetMs,usedPercent,freshness})

function usage(stamp:Sample['stamp'], now:number, mergeReadings:Owners['mergeReadings']):UsageSample {
  const accounts:Account[] = []
  for (const [type, provider, alias, kind, usedPercent] of [
    ['api','GitHub','Core','REST',40], ['model','Codex','Primary','Session',0],
    ['model','Codex','Second','Session',100], ['model','Claude','Studio','Weekly',null],
  ] as const) {
    const source = { provider, alias, accountRef:'private-' + alias, rank:1, host:'a', permission:'quota:read',
      readings:[{ kind, usedPercent, revision:1, resetMs:now+7_200_000, observedMs:now-6_000 }] }
    const request = { required:[{ kind }], nowMs:now, maxAgeMs:60_000 }
    assert.equal(mergeReadings(request, [{ ...source, permission:'none' }]), 'forbidden')
    const result = mergeReadings(request, [source, { ...source, host:'b' }])
    assert(typeof result==='object')
    assert.equal(result.pools.length,1)
    accounts.push({ type, alias, provider, windows:result.pools[0].windows.map(windowFields) })
  }
  return { stamp, expiresAtMs:stamp.expiresAtMs, accounts }
}

/** @internal Reproduce V0 #8807 with the installed quota reconciler. */
export function logins({stamp,now}:Pick<Sample,'stamp'|'now'>, mergeReadings:Owners['mergeReadings']):UsageSample {
  const accounts = ['default','second','unread'].map((alias,i) => {
    const provider='Claude', limits=['5h','7d']
    const request = { nowMs:now,maxAgeMs:60_000,required:limits.map(kind=>({kind})) }
    const source = { provider,alias,accountRef:'pool-'+alias,permission:'quota:read',rank:1,host:'saved',
      readings:i===2 ? [] : limits.map((kind,n)=>({ kind,revision:1,resetMs:now+3_600_000,
        usedPercent:[[10,29],[30,88]][i][n],observedMs:now-(i?7_200_000:42_000) })) }
    const result = mergeReadings(request,[source])
    assert(typeof result==='object')
    return { type:'model' as const,provider,alias,windows:result.pools[0].windows.map(windowFields) }
  })
  return { accounts,stamp,expiresAtMs:stamp.expiresAtMs }
}

/** @internal Couple the visible worker to the existing run snapshot, preserving its attempt and progress. */
export async function panelData({ mergeReadings, readFleet }:Owners, sample:Sample) {
  const { answers, stamp, binding, now, assigned, evidence } = sample
  const { project } = binding
  assert.equal(evidence.source.coverage,'complete')
  assert.deepEqual(evidence.key, assigned)
  const observedMs = now - 4
  const source = { project, gateway:'Studio' }, staleMs = 60_000
  const item = { work:'work-'+assigned.ticket, activity:{kind:'waiting' as const,reason:'paused',next:'resume'},
    child:{attempt:assigned.attempt,gateway:source.gateway,role:'Designer',observedMs,stopAckMs:null},
    deadlineMs:null, claim:null }
  const report = { connected:true, complete:true, observedMs, items:[item],
    capacity:null, applied:null, requested:null, usage:null }
  // One precomputed row simulates the Rust binding. The installed reader checks source scope and dates.
  const host:FleetHost = {
    permitted: who => who === binding.actor ? [source] : [],
    saved: async () => report, now: () => now,
    binding: { fleet():FleetTable {
      const fact = {gateway:source.gateway,connected:true,fresh:true,observedMs,ageMs:4}
      return { rows:[{ project, work:item.work, activity:item.activity, source:fact, sources:[fact],
        children:[item.child], conflictingChildren:[], claims:[], deadlineMs:null }],
        missing:[], empty:[], capacity:[], partial:false }
    } },
  }
  const signal = new AbortController().signal
  const request = { projects:[project],staleMs }
  assert.equal(await readFleet(request,'other',host,signal),'denied')
  const result = await readFleet(request,binding.actor,host,signal)
  assert(typeof result==='object')
  assert.equal(result.rows.length,1)
  const { asOfMs, missing, partial } = result
  const rows = result.rows.map(({project,work,source,activity,children,conflictingChildren}) =>
    ({project,work,source,activity:{kind:activity.kind},children,conflictingChildren}))
  const fleet:FleetSample = { stamp, expiresAtMs:stamp.expiresAtMs, asOfMs, staleMs, rows, sources:[source], missing, partial,
    assignments:[{ ...assigned, work:item.work, gateway:source.gateway }] }
  const data = { binding, stamp, assigned, evidence, answers, now, fleet, usage:usage(stamp,now,mergeReadings) }
  assert(!/private-|secret-|Not for export|admitted-|repository_url/.test(JSON.stringify(data)))
  return data
}
