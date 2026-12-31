// A restart harness, never a delivery channel. Launch the same fresh process repeatedly.
// No previous output, action name, ticket, revision, stage or finding is passed to it.
import assert from 'node:assert/strict'
import { mkdtempSync,readFileSync,writeFileSync,existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { deserialize } from 'node:v8'
const expected={
  sibling:'landed',drop:'landed',cold:'landed',reverse:'landed',
  'no-entry':'no queue confirmation','no-link':'landing association unavailable',
  'old-sweep':'older sweep still pending',
  'shared-sweep':'same sweep ID for two findings',
  'no-stop':'unconfirmed stop','no-page':'incomplete publication',
  'no-send':'unconfirmed delivery','no-answer':'one finding left','no-decision':'owner decision missing'
}
const all=process.argv.length>2?process.argv.slice(2):Object.keys(expected)
for (const mode of all) {
  assert(Object.hasOwn(expected,mode))
  const root=mkdtempSync(join(tmpdir(),'game-check-'))
  const env={PATH:process.env.PATH,TMPDIR:tmpdir(),LANG:'C'}
  const trace=[]
  function invoke(name,...args) {
    const child=spawnSync(process.execPath,['--no-warnings',name+'.mjs',root,...args],
      {env,timeout:30000,encoding:'utf8'})
    const ok=name==='coordinator'?[79]:name==='project'?[0]:[0,79,80,81,84,85,86,87,88,89,90,91]
    if(!ok.includes(child.status)) {
      console.error({root,name,mode,status:child.status,prior:trace.slice(-4),stderr:child.stderr})
      throw child.error??new Error('unexpected reader result')
    }
    const events=child.stdout.trim().split('\n').filter(Boolean).map(s=>JSON.parse(s))
    trace.push({reader:name,exit:child.status,events})
    return events.at(-1)
  }
  invoke('project',mode)
  if(!['cold','old-sweep'].includes(mode)) invoke('coordinator')
  let final,terminal=0
  for(let n=0;n<28 && terminal<3;n++) {
    final=invoke('listen')
    if (['already landed','held'].includes(final?.id)) terminal++
    else terminal=0
  }
  const history=trace.flatMap(t=>t.events)
  assert.equal(terminal,3,JSON.stringify(trace))
  assert.equal(history.filter(e=>e.id==='unrelated').length,1)
  assert.equal(history.find(e=>e.id==='unrelated').priorReviews,['cold','old-sweep'].includes(mode)?0:1)
  using db=new DatabaseSync(join(root,'host','host.sqlite'),{readOnly:true})
  function load(id) {
    const row=db.prepare('SELECT value FROM journal WHERE id = ?').get(id)
    return row && deserialize(row.value)
  }
  const admissions=load('admissions')
  const actions=admissions.filter(a=>a.ref==='42').map(a=>a.kind)
  const turns=load('turns')
  assert.equal(turns.filter(t=>t.work==='43').length,1)
  assert.equal(new Set(admissions.map(a=>a.attempt)).size,admissions.length)
  const status=expected[mode]
  const success=status==='landed'
  const queue=success||mode==='no-entry'||mode==='no-link'
  const later=queue||mode==='no-decision'
  const repair=later||mode==='old-sweep'||mode==='shared-sweep'||mode==='no-answer'||mode==='no-send'
  assert.deepEqual(actions,later?['review','repair','review']:repair?['review','repair']:['review'])
  assert.equal(turns.filter(t=>t.work==='42').length,later?2:1)
  const resultPath=join(root,'landing.json')
  assert.equal(existsSync(resultPath),success)
  const exits=trace.map(t=>t.exit).filter(Boolean)
  const once=code=>exits.filter(e=>e===code).length
  assert.equal(once(89),mode==='sibling'?1:0)
  assert.equal(once(90),queue?1:0)
  assert.equal(once(91),success||mode==='no-link'?1:0)
  assert.equal(existsSync(join(root,'merge.sqlite')),queue)
  let submissions=0
  if (queue) {
    using target=new DatabaseSync(join(root,'target.sqlite'),{readOnly:true})
    const entries=deserialize(target.prepare('SELECT data FROM journal').get().data)
    submissions=entries.size
    assert.equal(submissions,mode==='no-entry'?0:1)
    if (submissions) {
      const row=[...entries.values()][0]
      assert.equal(row.readbacks,1)
      assert.equal(row.answer.entry,'entry-42')
      assert.equal(row.candidate.tree,'c9a2b412bbc1dee9dc16ba2b6540bd78d6d29625')
    }
  }
  const reports=db.prepare("SELECT 1 FROM sqlite_master WHERE name='desk'").get()
  const state=reports&&deserialize(db.prepare('SELECT data FROM desk').get().data)
  assert.equal(state?.posts.length??0,mode==='no-stop'?0:2)
  assert.equal(state?.requests??0,mode==='no-stop'?0:2)
  assert.equal(state?.linked.size??0,mode==='no-send'?1:repair?2:0)
  if(mode==='no-page') assert.equal(state.manual.size,1)
  using mirror=new DatabaseSync(join(root,'host','mirror.sqlite'),{readOnly:true})
  const pending=mirror.prepare('SELECT count(*) AS count FROM changes WHERE held=0').get().count
  assert.equal(pending,mode==='old-sweep'?1:0)
  const sent=load('listener')??new Map()
  const issued=[...sent.values()].filter(e=>e.issued)
  const delivery=issued.map(e=>e.status.receipt)
  using endpoint=new DatabaseSync(join(root,'host','endpoint.sqlite'),{readOnly:true})
  const arrived=endpoint.prepare('SELECT data FROM inbox ORDER BY seq').all().map(r=>deserialize(r.data))
  assert.equal(new Set(arrived.map(row=>row.key.messageId)).size,arrived.length)
  for (const {key} of arrived) {
    assert.equal(key.targetAttempt,'W1')
    assert.equal(key.session,'session-W1')
    assert.deepEqual(sent.get(key.messageId).key,key)
  }
  const actionsSeen=arrived.map(row=>row.action)
  assert.deepEqual(actionsSeen,mode==='shared-sweep'?['wake']:later||mode==='old-sweep'||mode==='no-answer'?['wake','nextTurn']:[])
  if(later||mode==='old-sweep'||mode==='no-answer') {
    assert.deepEqual(delivery,['consumed','consumed'])
    assert.equal(once(87),2)
    assert.equal(history.filter(e=>e.id==='partial').length,1)
  } else if(mode==='shared-sweep') {
    assert.deepEqual(delivery,['consumed'])
    assert.equal(once(87),1)
  } else if(mode==='no-send') {
    assert.deepEqual(delivery,['unknown'])
    assert.equal(once(85),1)
  } else assert.equal(issued.length,0)
  if(success) {
    const result=JSON.parse(readFileSync(resultPath,'utf8'))
    assert.equal(final.id,'already landed')
    assert.equal(result.tree,'c9a2b412bbc1dee9dc16ba2b6540bd78d6d29625')
    assert.equal(result.submitted,1)
    assert.equal(result.readbacks,1)
    assert.equal(result.realDeployment,false)
    assert.equal(history.filter(a=>a.kind==='landed').length,1)
    assert.equal(once(81),2)
    assert.equal(once(84),1)
    assert.equal(once(86),1)
    assert.equal(once(88),1)
  } else assert.equal(final.reason,status)
  const outcome={mode,status,listeners:trace.filter(t=>t.reader==='listen').length,exits,
    actions,pending,submissions,turns:turns.map(t=>t.work),comments:state?.posts.length??0,actionsSeen,delivery,
    other:history.find(e=>e.id==='unrelated').ref,terminalReads:terminal}
  console.log(JSON.stringify(outcome))
  writeFileSync(join(root,'test-results.json'),JSON.stringify({outcome,trace},null,2))
}
