// Compare the installed Workflow operation with results generated from Review.lean.
// From a disposable consumer, run node compare.mjs < oracle.csv.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { advance } from '@aiur/group-workflow/graph'
import { reviewRound } from '@aiur/group-workflow/round'

const rows = readFileSync(0, 'utf8').trimEnd().split(/\r?\n/).map(s => s.split(','))
assert.equal(rows.length, 21828)
const steps = [
  { id:'build', kind:'work', needs:[], by:{id:'maker', family:'a'}, instructions:'Ship controls', retries:0 },
  { id:'inspect', kind:'review', needs:['build'], reviews:['build'], differentFamily:true,
    by:{id:'reader',family:'b'}, instructions:'Check movement and firing', retries:1 }
]
const available = new Set(['reader'])
const plan = advance({steps, available})
assert.equal(plan.error, undefined)
const { definition } = plan
const receipts = [{ step:'build', by:'maker', definition }]

function sheet(previous, bits, sample) {
  const [valid,notice,fresh,changed] = [...bits].map(x=>x==='1')
  const round=previous.length+1
  const head=fresh ? 'head-'+round : 'head-1'
  const target={
    scope:'local', repoId:'trial', ref:'game-42', generation:'T1', claimGeneration:'A'+round,
    definition, step:'inspect', pull:{id:'3',base:'base-'+round,head}, round,
    notification:notice?'notice-'+round:null, writer:'maker', reviewer:'reader'
  }
  const approved={target,change:'contribution-'+(changed?round:round-1),feedback:'observations-'+round}
  const read={steps, available, receipts, previous, approved, current:structuredClone(approved),
    complete:true, ready:true, eligible:true, open:true}
  if (!valid) switch (sample) {
    case 0: read.ready=false; break
    case 1: read.complete=false; break
    case 2: read.eligible=false; break
    case 3: read.current.feedback+='-edited'; break
    case 4: read.open=false; break
    case 5: read.current=null; break
    default: throw new Error('sample')
  }
  return read
}

const old=[]
function earlier(i,kind,head,sample) {
  const {handoff,change}=old[i]
  const attempt='worker-'+i
  const stop={attempt,confirmed:true}
  const one={id:'move-'+i,revision:'r1'}, two={id:'fire-'+i,revision:'r1'}
  const report={attempt,complete:true,findings:[one,two]}
  const observed=[{...one,publication:'posted',comment:'move-post-'+i,thread:'thread-'+i},
    {...two,publication:'draft'}]
  const fixed=f=>({...f,head,outcome:'fixed',commit:'repair-'+f.id,test:'pass-'+head})
  const contested=f=>({...f,head,outcome:'disputed'})
  const a=[fixed(one),fixed(two)]
  const row={handoff,change,attempt,stop,report,observed,answers:a}
  if (kind==='s') switch(sample) {
    case 0: break
    case 1: a[1]={...two,head,outcome:'adjudicated',decision:'decision-'+i}; break
    case 2: a.push({...a[0]}); break
    case 3: observed.push({...observed[0]}); break
    case 4: {
      const human={id:'other-'+i,revision:'rh'}
      observed.push({...human,publication:'human'})
      a.push(fixed(human))
      break
    }
    case 5: a.reverse(); observed.reverse(); break
    default: throw new Error('sample')
  }
  else if (kind==='m') switch (sample) {
    case 0: a.pop(); break
    case 1: a[0].head='earlier'; break
    case 2: a[0].revision='r0'; break
    case 3: a[1]={...contested(two),head:'old'}; break
    case 4: a[1]={...contested(two),revision:'r0'}; break
    case 5: observed.push({id:'other-'+i,revision:'rh',publication:'human'}); break
  }
  else if (kind==='d') {
    a[0]=contested(one)
    switch (sample) {
      case 0: break
      case 1: a.pop(); break
      case 2: a[1].revision='r0'; break
      case 3: a[1]=contested(two); break
      case 4: a[1].head='old'; a.reverse(); break
      case 5: a[0]=fixed(one); a[1]=contested(two); break
    }
  }
  else if (kind==='u') {
    // Even a current dispute must wait for missing evidence.
    a[0]=contested(one)
    switch (sample) {
      case 0: row.stop=null; break
      case 1: stop.attempt='another-worker'; break
      case 2: report.complete=false; break
      case 3: observed[1].publication='unknown'; break
      case 4: observed[0].thread=''; break
      case 5: a.push({...a[0],outcome:'adjudicated',decision:'different'}); break
    }
  }
  else throw new Error('unknown outcome')
  return row
}

function input(history,bits,sample) {
  const head=bits[2]==='1'?'head-'+(history.length+1):'head-1'
  return sheet([...history].map((kind,i)=>earlier(i,kind,head,sample)),bits,sample)
}

// Build old handoffs with the public operation, starting at the first review.
for (let i=0;i<5;i++) {
  const read=input('s'.repeat(i),'1111',0)
  const result=reviewRound(read)
  assert.equal(result.status,'ready')
  old.push({handoff:result.handoff,change:read.approved.change})
}

export { input, rows }

if (import.meta.main) {
  const counts={ready:0,human:0,held:0}, keys=new Map(), seen=new Set()
  const errors=[]
  let comparisons=0, stable=0
  for (const [history,bits,want] of rows) {
    const id=history+'-'+bits
    assert(/^[smdu]{0,5}$/.test(history) && /^[01]{4}$/.test(bits) && Object.hasOwn(counts,want))
    assert(!seen.has(id)); seen.add(id)
    for (let sample=0;sample<6;sample++) {
      const read=input(history,bits,sample), got=reviewRound(read)
      comparisons++
      counts[want]++
      if (got.status!==want || (want==='ready')!==Object.hasOwn(got,'handoff')) {
        errors.push({history,bits,sample,want,got:got.status,reason:got.reason})
        continue
      }
      if (got.status==='ready') {
        const {key, ...target}=got.handoff
        assert.deepEqual(target,read.approved.target)
        assert(key && typeof key==='string')
        if (keys.has(history)) assert.equal(keys.get(history),key)
        keys.set(history,key)
        // A renewed grant may change the handoff. Re-observing the same round must not change its run.
        read.approved.target.claimGeneration='next-grant'
        read.approved.target.notification='replacement-notice'
        read.current=structuredClone(read.approved)
        const again=reviewRound(read)
        assert.equal(again.status,'ready')
        assert.equal(again.handoff.key,key)
        assert.equal(again.handoff.claimGeneration,'next-grant')
        stable++
      }
    }
  }
  const summary={version:process.version, vectors:seen.size, samplesPerVector:6, comparisons,counts,
    stable,uniqueKeys:new Set(keys.values()).size,differences:errors.length,examples:errors.slice(0,5)}
  console.log(JSON.stringify(summary))
  assert.equal(errors.length,0)
  assert.equal(summary.uniqueKeys,6)
  assert.equal(comparisons,130968)
  assert.equal(stable,36)
}
