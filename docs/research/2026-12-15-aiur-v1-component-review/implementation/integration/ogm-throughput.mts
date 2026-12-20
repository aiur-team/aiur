// Offline recount of OGM af304ab. Reads only the published snapshot, never repository credentials.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import signals from './ogm-signals.json' with {type:'json'}

const dir=process.argv[2]
assert(dir,'Supply the original data directory as described in OGM-THROUGHPUT.md')
const pins={
  ci_runs_daily: '7a4b7a7d31a5f0dc7437582569f077d1d001c66f',
  conflict_events_host: 'ed2ac51fbc4acc22cdc7631c74d927da2cf030dd',
  core_bump_daily: '12e3930249f2801a7b4abb2f29dcd64219722ee9',
  core_merged_ci: 'bb4739138d2689a2f5aa39e2522086a7fd02d061',
  daily_summary: '206f2e6a692aef656c0b6ebd72c9378c00d16a18',
  drain_events: '22ae4265d192956e3cfcd0abe3dea0be38b0c9c7',
  drain_sendback_reasons: '9ecbe0d5fb28ecc497044afd1b044efce1a801f4',
  failed_jobs: 'a744d4d85795ba93882757e9e2fd9c4ce540de4a',
  failing_specs: 'a382881e56ee1d141fd10d03787d019b479529fa',
  hotspots_core: 'c0a206cdc88c0ce01e94a7c49bba6e484f481563',
  hotspots_games: 'f181745c07a68e0e4b134c3602e2c43bb1ba77e1',
  main_verdicts: 'faacba182d48b0b4bf9da05a4b8038520828d57c',
  og_batches: '29781d00f2fa74752c55d86eb23d0422f866b44f',
  open_queue_hourly: '5fe7d0604792eccde5002ccd1a4700b2665b2c0b',
  prs_core: 'b3f37e1a140674b0036391f4e21192b35426def3',
  prs_games: 'cab13c49fc2fe3ad49ff98eeb13df28025308503',
  publish_fail_reasons: '295459786c7f8084d7e79c2096f0f728a6ac58d4',
  publishes_daily: '36020a95518c32a3d2fce71bc5566153ebb8e0ab',
  staleness_buckets: 'a0609a024a0a8e60090a213425510b912fcb4b72',
  summary: '9cde13a5b11f196ee522927d2f7dc2b9b3ee7b19',
}
type Row=Record<string,string>
const tables:Record<string,Row[]>={}
// These exact blobs use one line per record. Split only outside quoted cells.
for(const [name,hash] of Object.entries(pins)){
  const raw=readFileSync(join(dir,name+'.csv'))
  assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),hash,name)
  const [header,...lines]=raw.toString().trimEnd().split(/\r?\n/)
  const split=(line:string)=>Array.from((','+line).matchAll(/,("(?:[^"]|"")*"|[^,]*)/g),m=>
    m[1].startsWith('"')?m[1].slice(1,-1).replaceAll('""','"'):m[1])
  const keys=split(header)
  tables[name]=lines.map(line=>{
    const cells=split(line)
    assert.equal(cells.length,keys.length,name)
    return Object.fromEntries(keys.map((key,i)=>[key,cells[i]]))
  })
}

function check(name:string,actual:number[],expected:number[]){
  assert.deepEqual(actual.map(n=>+n.toFixed(2)),expected,name)
  console.log(name,expected.join(' / '))
}
const sum=(rows:Row[],key:string)=>rows.reduce((n,r)=>n+Number(r[key]),0)
const median=(ns:number[])=>{
  const sorted=ns.toSorted((a,b)=>a-b)
  return (sorted[Math.floor(ns.length/2)]+sorted[Math.floor((ns.length-1)/2)])/2
}
const {prs_core:core,prs_games:games,open_queue_hourly:hours,main_verdicts:verdicts}=tables
for(const [repo,rows] of [['core',core],['games',games]] as const){
  assert.equal(new Set(rows.map(r=>r.number)).size,rows.length)
  let open=+hours[0][repo+'_open']
  for(const day of tables.daily_summary.filter(r=>r.repo===repo)){
    const counts=['created','merged','closed_unmerged'].map(field=>rows.filter(r=>r[field].startsWith(day.day)).length)
    open+=counts[0]-counts[1]-counts[2]
    check(repo+' '+day.day,[...counts,open],[+day.opened,+day.merged,+day.closed_unmerged,+day.open_at_end])
  }
  assert.equal(rows.filter(r=>r.state==='OPEN').length,open)
}
check('Hours, >12 non-draft, >12 all, peak', [hours.length,hours.filter(r=>+r.core_open_nondraft>12).length,
  hours.filter(r=>+r.core_open>12).length,Math.max(...hours.map(r=>+r.core_open))],[184,92,149,128])
const merged=core.filter(r=>r.merged)
const paired=merged.filter(r=>r.created>='2026-12-09')
const fresh=paired.filter(r=>r.behind_main_at_open==='0' && r.force_pushes==='0' && r.close_reopen==='0')
const observed=fresh.filter(r=>r.behind_main_at_merge!=='')
check('Merged, paired, fresh subset, measured, behind at merge',[merged.length,paired.length,fresh.length,observed.length,
  observed.filter(r=>+r.behind_main_at_merge>0).length],[514,506,222,215,198])
function sync(rows:Row[]){return [rows.length,rows.filter(r=>+r.sync_commits>0).length]}
check('Fresh subset size and syncs, <5 then ≥20 advances',[...sync(fresh.filter(r=>+r.main_merges_while_open<5)),
  ...sync(fresh.filter(r=>+r.main_merges_while_open>=20))],[65,2,52,32])
const closed=core.filter(r=>r.closed_unmerged)
const large=closed.filter(r=>+r.changed_files>100)
check('Closed without merge, large, sync occurrences on large and all',
  [closed.length,large.length,sum(large,'sync_commits'),sum(closed,'sync_commits')],[44,17,300,355])
const screen=core.filter(r=>r.files.split(';').includes('apps/web/src/routes/game/GameScreen.tsx'))
const end=(r:Row)=>r.merged||r.closed_unmerged||'2026-12-16T16:00:00Z'
const overlap=screen.flatMap((a,i)=>screen.slice(i+1).filter(b=>a.created<end(b)&&b.created<end(a)).map(b=>[a,b]))
check('Incomplete Core lists, screen PRs, pairs, pairs with unmerged closure',
  [core.filter(r=>r.files_listed!=='True').length,screen.length,overlap.length,overlap.filter(rs=>rs.some(r=>r.closed_unmerged)).length],[38,58,700,422])

const ci=tables.core_merged_ci
const byNumber=new Map(merged.map(r=>[r.number,r]))
assert.equal(new Set(ci.map(r=>r.number)).size,merged.length)
const times=ci.map(row=>{
  const pr=byNumber.get(row.number)
  assert(pr && pr.merged===row.merged && pr.ready)
  const minutes=(Date.parse(pr.merged)-Date.parse(pr.ready))/60000
  const after=row.green_to_merge_min===''?NaN:+row.green_to_merge_min
  return {before:minutes-after,after}
})
const missing=ci.filter(r=>!r.green_to_merge_min)
const ordered=times.filter(t=>t.before>=0 && t.after>=0)
check('CI rows, unmatched, ordered, longer before green, median minutes before and after',
  [ci.length,missing.length,ordered.length,ordered.filter(t=>t.before>t.after).length,
    median(ordered.map(t=>t.before)),median(ordered.map(t=>t.after))],[514,113,400,390,89.61,1.6])
check('Cancellations in unmatched and all merged rows',[sum(missing,'ci_cancelled'),sum(ci,'ci_cancelled')],[477,886])
const runs=tables.ci_runs_daily.filter(r=>r.event==='pull_request')
check('PR runs, cancelled, other',[sum(runs,'runs'),sum(runs,'cancelled'),sum(runs,'other')],[1892,1004,11])
const red=verdicts.filter(r=>r.state==='failure')
const long=red.filter(r=>+r.hours>=4)
const short=red.filter(r=>+r.hours<1)
check('Red spells and hours, all, long, short',[red.length,sum(red,'hours'),long.length,sum(long,'hours'),
  short.length,sum(short,'hours')],[49,102.77,5,69.61,30,8.98])
for(const r of red){
  const next=verdicts[verdicts.indexOf(r)+1]
  assert(next.state==='success' && next.first_sha!==r.first_sha)
  const jobs=signals.filter(j=>j.run===+r.first_run)
  const names=r.failed_jobs.split(';').map(s=>s.startsWith('browser tests (web')?'web':s)
  assert.deepEqual(jobs.map(j=>j.check).sort(),names.sort(),r.first_run)
}
assert.equal(new Set(signals.map(j=>j.job)).size,54)
const web=signals.filter(j=>j.check==='web')
const files=['app-switch-pause.spec.ts','local-stack.case.ts','build-chat.spec.ts']
const count=(names:string[])=>new Set(web.filter(j=>names.some(f=>j.evidence.includes('/'+f+':'))).map(j=>j.run)).size
check('All jobs, web jobs, web spells, top files and union',[signals.length,web.length,new Set(web.map(j=>j.run)).size,
  ...files.map(f=>count([f])),count(files)],[54,43,42,15,10,9,34])
const split=tables.failed_jobs.filter(r=>r.event==='pull_request' && r.job.startsWith('browser tests (web '))
check('PR split web job failures, same SHA success proxy',[sum(split,'failed'),sum(split,'failed_then_passed_same_sha')],[703,94])

const bumps=games.filter(r=>r.branch_kind==='executor/core-bump' && r.merged)
check('Merged Core bumps and those touching the lockfile',[bumps.length,
  bumps.filter(r=>r.files.split(';').includes('pnpm-lock.yaml')).length],[39,39])
const batches=tables.og_batches
const single=batches.filter(r=>r.prs==='1')
const timed=batches.filter(r=>r.lock_held_min!=='')
check('Games batches, singletons, timed, median minutes, CI sets, red sets',[batches.length,single.length,timed.length,
  median(timed.map(r=>+r.lock_held_min)),sum(batches,'ci_sets'),sum(batches,'red_sets')],[123,102,118,10.8,130,19])
function loadGroups(before:string){
  return [false,true].flatMap(high=>{
    const rows=single.filter(r=>r.ci_sets==='1' && r.start<before && (+r.max_load>60)===high)
    assert(rows.every(r=>r.lock_held_min!==''))
    return [rows.length,median(rows.map(r=>+r.lock_held_min))]
  })
}
check('One-set singletons by load, all and before Dec 14',[...loadGroups('2026-12-17'),...loadGroups('2026-12-14')],
  [50,7.3,48,11.35,21,11.3,41,11.3])
const pub=tables.publishes_daily
const late=pub.filter(r=>r.day>='2026-12-14')
check('Failed and total publications, all and since Dec 14, reason matches',
  [sum(pub,'fail'),sum(pub,'ok')+sum(pub,'fail'),sum(late,'fail'),sum(late,'ok')+sum(late,'fail'),
    sum(tables.publish_fail_reasons,'count')],[299,479,255,271,51])
