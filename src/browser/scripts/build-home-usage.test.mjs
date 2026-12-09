import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fmtLeft, avgKnown, stripHTML, navHTML } from '../../priv/static/build-home/usage-render.js'
const now=1791408000000
const fixture = name => JSON.parse(readFileSync(new URL(`../../test/fixtures/build_home/usage/${name}.json`,import.meta.url)))
const html = name => stripHTML(fixture(name),now)
const tip = text => text.replaceAll('&quot;','"').replaceAll('&amp;','&')

test('design durations floor minutes, pad hours and omit zero day hours', () => {
  assert.deepEqual([87,250,10020,1560,182,4560,58,7260,161,6300,135,3240,37,20,31680].map(m => fmtLeft(m*60000)),
    ['1h 27m','4h 10m','6d 23h','1d 2h','3h 02m','3d 4h','58m','5d 1h','2h 41m','4d 9h','2h 15m','2d 6h','37m','20m','22d'])
  assert.equal(fmtLeft(119999), '1m'); assert.equal(fmtLeft(-60000),'0m')
})
test('mean includes only known integers including exact zero', () => {
  assert.deepEqual([[null,40],[null],[0]].map(avgKnown),[40,null,0])
})
test('unknown model is dashed, partial model retains its remaining percentage and honest tooltip', () => {
  const u=fixture('partial'); u.apis=[]; const s=stripHTML(u,now)
  // #8252: a login with no reading in any window is one dashed line, not one per window.
  assert.match(s,/<span class="ax-bar none"><\/span><span class="ax-rs"><span class="ax-no">not observed/)
  assert.match(s,/<span class="ax-pc">40% left/)
  assert.match(s,/<i class="" style="width:40%"/)
  assert.match(tip(s), /Claude Max · work",\[\["Limits","not observed"/)
  assert.match(s,/×2/)
  assert.match(s,/<span class="ax-pc">unknown<\/span>/)
  assert.match(navHTML(u,now),/<span class="ax-np">unknown<\/span>/)
  const unknown=fixture('unknown');unknown.apis=[]
  assert.doesNotMatch(stripHTML(unknown,now),/0%|class="z"|null%/)
  unknown.providers[0].session.acc=[]
  assert.match(stripHTML(unknown,now),/class="ax-seg none"/)
})
test('#7757 each login draws its own full-width bar per window, stacked, with its own reset', () => {
  const u=fixture('partial'); u.apis=[]
  Object.assign(u.providers[0],{session:{acc:[70,40],resets:[now+3600000,now+7200000],reset_at:now+3600000,win:'5h'},weekly:{acc:[90,20],resets:[now+86400000,now+172800000],reset_at:now+86400000,win:'7d'}})
  const s=stripHTML(u,now)
  const bars=s.match(/<span class="ax-bar">.*?<span class="ax-rs">/g)
  assert.equal(bars.length,4)
  for (const b of bars) assert.equal(b.match(/class="ax-seg/g).length,1)
  assert.equal((s.match(/class="ax-ln by acct"/g)??[]).length,2)
  for (const pc of ['70% left','40% left','90% left','20% left']) assert.ok(s.includes(`<span class="ax-pc">${pc}`) || s.includes(`<span class="ax-pc hi">${pc}`), pc)
  assert.match(s,/<span>1h 00m<em>\/5h<\/em>/); assert.match(s,/<span>2h 00m<em>\/5h<\/em>/)
  assert.match(s,/aria-label="Claude Pro · personal · resets in 2h 00m/)
  const single=fixture('unknown');single.apis=[];single.providers[0].session.acc=[40]
  const one=stripHTML(single,now)
  const windows=[single.providers[0].session,single.providers[0].weekly].filter(Boolean).length
  assert.doesNotMatch(one,/acct/);assert.equal((one.match(/class="ax-ln[ "]/g)??[]).length,windows)
  assert.match(one,/aria-label="Codex\. Session window 5h 40% left\."/)
})
test('#7757 a failed provider read says unavailable and shows its age', () => {
  const u=fixture('one');u.apis=[]
  Object.assign(u.providers[0],{none:true,stale:true,session:null,weekly:null,observed_at:now-600000,note:'Transport error'})
  const s=stripHTML(u,now)
  assert.match(s,/<span class="ax-no">unavailable<\/span>/)
  assert.match(tip(s),/"Limits","Transport error".*"Observed","10m ago"/)
  assert.doesNotMatch(s,/\d+% left/)
})
test('model and API remaining tones share thresholds and match segment fill', () => {
  for (const n of [0,10,20,50,100]) {
    const cls=n <= 10 ? ' max' : n <= 20 ? ' hi' : ''
    const seg=`${n === 0 ? 'z' : ''}${n <= 10 ? ' max' : n <= 20 ? ' hi' : ''}`
    const model=fixture('unknown');model.apis=[];model.providers[0].session.acc=[n]
    const api=fixture('one');api.providers=[];api.apis[0].lines[0].acc=[n]
    for (const s of [stripHTML(model,now),stripHTML(api,now)]) {
      assert.ok(s.includes(`<span class="ax-pc${cls}">${n}% left`))
      assert.ok(s.includes(`<i class="${seg}" style="width:${n}%"`))
    }
  }
})
test('reset unknown and ended never claim a countdown or window length', () => {
  const u=fixture('unknown');u.apis=[];const s=stripHTML(u,now)
  assert.match(s,/reset unknown/);assert.doesNotMatch(s,/resets in/)
  assert.match(s,/<span class="ax-pc max"><\/span><span class="ax-bar"><span class="ax-seg none"><\/span><\/span>/)
  const e=fixture('ended');e.apis=[];e.providers[0].session.win=null
  const ended=stripHTML(e,now)
  assert.match(ended,/window ended/);assert.match(ended,/class="ax-ln(?: by)? stale"/)
  assert.doesNotMatch(ended,/<em>|resets in/)
})
test('stale observation ages, never observed, holds and provider notes appear in tips', () => {
  assert.match(html('stale'),/ax-r2 stale/)
  assert.match(tip(html('stale')),/ · stale.*"Observed","12m ago"/)
  const u=fixture('stale');u.providers[0].observed_at=null
  assert.match(tip(stripHTML(u,now)),/"Observed","never"/)
  assert.match(tip(html('hold')),/"Held for","37m"/)
  assert.match(tip(html('none')),/Awaiting first observation/)
  assert.match(tip(html('none')),/Last known 40% \(previous boot\)/)
})
test('GitHub quota tooltip shows the age of the 60 second snapshot used by the build chip', () => {
  const u=fixture('one');u.apis[0].snapshot_observed_at=now-60000
  assert.match(tip(stripHTML(u,now)),/"Snapshot age","1m ago"/)
})
test('credits distinguish unknown amounts, missing windows keep a visible row', () => {
  const s=html('credits')
  assert.match(s,/<b class="ax-usd">\$10.40/)
  assert.match(s,/<span class="ax-no">unknown/)
  assert.doesNotMatch(s,/<b class="ax-usd">unknown/)
  assert.match(s,/ElevenLabs · renews in 1h 00m/)
  assert.equal((html('onewin').match(/class="ax-ln(?: by)?"/g)??[]).length,2)
  assert.match(html('onewin'),/<span class="ax-no">not observed<\/span>/)
})
test('#8252 a prepaid balance line shows percent and USD where a reset would be, never reset unknown', () => {
  const u=fixture('one');u.providers=[]
  u.apis=[{...u.apis[0],name:'fal.ai',icon:null,mono:'F',lines:[{tag:'usage',acc:[42],reset_at:null,win:null,tip:[],hold_until:null,usd:'$24.50'}]}]
  const s=stripHTML(u,now)
  assert.match(s,/<span class="ax-pc">42% left<\/span>.*<span class="ax-rs"><b class="ax-usd">\$24.50<\/b><\/span>/)
  assert.doesNotMatch(s,/reset unknown/)
  u.apis[0].lines[0]={...u.apis[0].lines[0],acc:[null],usd:null}
  const unknown=stripHTML(u,now)
  assert.doesNotMatch(unknown,/reset unknown|ax-usd|\d+% left/)
  assert.match(unknown,/<span class="ax-rs"><\/span>/)
})
test('#8252 an unreadable API is named, says usage not readable with its reason, and invents no percent', () => {
  const u=fixture('one');u.providers=[]
  u.apis=[{...u.apis[0],name:'OpenAI',icon:null,mono:'O',lines:null,none:true,unreadable:true,note:'no account quota API is configured'}]
  const s=stripHTML(u,now)
  assert.match(s,/<b>OpenAI<\/b>/)
  assert.match(s,/<span class="ax-no">usage not readable<\/span>/)
  assert.match(tip(s),/\["Reason","no account quota API is configured"\]/)
  assert.doesNotMatch(s,/\d+% left|reset unknown|not observed/)
})
test('#8252 a Claude login with no reading renders once as unreadable, after the read logins', () => {
  const u=fixture('partial'); u.apis=[]
  Object.assign(u.providers[0],{accounts:['default','everdred'],
    session:{acc:[73,null],resets:[now+3600000,null],reset_at:now+3600000,win:'5h',notes:[null,'not signed in']},
    weekly:{acc:[100,null],resets:[now+86400000,null],reset_at:now+86400000,win:'7d',notes:[null,'not signed in']}})
  const s=stripHTML(u,now)
  const lines=s.match(/class="ax-ln[ "]/g)
  assert.equal(lines.length,3)
  assert.doesNotMatch(s,/reset unknown/)
  assert.equal((s.match(/usage not readable/g)??[]).length,1)
  assert.ok(s.indexOf('73% left')<s.indexOf('usage not readable') && s.indexOf('100% left')<s.indexOf('usage not readable'))
  assert.match(tip(s),/everdred",\[\["Reason","not signed in"\]/)
})
test('all payload text is escaped and unknown identity keys use mono fallback', () => {
  const s=html('hostile')
  assert.doesNotMatch(s,/<img|<script/)
  for (const cls of ['ax-mono','ax-tg','ax-usd']) assert.match(s,new RegExp(`class="${cls}"[^>]*>&lt;img`))
  const u=fixture('one');Object.assign(u.providers[0],{logo:'muse',mono:null,icon:'toString',name:'Zed'})
  assert.match(stripHTML(u,now),/class="ax-mono">Z/)
  assert.match(html('n2'),/class="ax-ic"><svg/)
  assert.match(html('n7'),/n7 lay-cols/)
  assert.match(html('n2'),/n2 lay-rows/)
})
test('empty counts, locked privacy and unavailable cause render explicit states', () => {
  assert.match(html('one'),/APIs<span>1 API/)
  assert.match(html('one'),/<span class="ax-cnt" id="ax-cnt">1 model/)
  assert.match(html('empty'),/0 models/);assert.match(html('empty'),/No providers configured/)
  const locked=html('locked');assert.match(locked,/role="status"/)
  assert.match(locked,/Financial data locked/);assert.doesNotMatch(locked,/ax-ln|%|\$/)
  assert.match(html('unavailable'),/Usage unavailable.*The usage source failed/)
  assert.match(stripHTML({state:'unavailable',reason:'mystery'},now),/Reason unknown/)
  assert.match(stripHTML({state:'unavailable',reason:'usage_read_timeout'},now),/Usage unavailable.*The usage read was slow; retrying\./)
  assert.match(stripHTML({state:'unavailable',reason:'constructor'},now),/Reason unknown/)
})

test('before the first snapshot usage leaves the dead-render host untouched', async () => {
  const {resetState}=await import('../../priv/static/build-home/state.js')
  const {renderUsage}=await import('../../priv/static/build-home/usage.js')
  resetState(); assert.doesNotThrow(renderUsage)
})

test('remaining API strip values render full, half and empty with explicit unknown', () => {
  const u=fixture('n2'); u.apis = [{...u.apis[0], lines: [
    {tag:'core',acc:[100],reset_at:now+60000,win:'1h',tip:[['Requests left','5,000 of 5,000 left · 100% left']]},
    {tag:'gql',acc:[50],reset_at:now+60000,win:'1h',tip:[['Points left','2,500 of 5,000 left · 50% left']]},
    {tag:'rest',acc:[5],reset_at:now+60000,win:'1h',tip:[['Requests left','0 of 5,000 left · 5% left']]},
    {tag:'critical',acc:[10],reset_at:now+60000,win:'1h',tip:[['Requests left','10% left']]},
    {tag:'warning',acc:[20],reset_at:now+60000,win:'1h',tip:[['Requests left','20% left']]},
    {tag:'unknown',acc:[null],reset_at:null,win:null,tip:[['Budget','not observed']]},
  ]}];
  const s=stripHTML(u,now);
  assert.match(s,/<span class="ax-pc">100% left/);
  assert.match(s,/<span class="ax-pc">50% left/);
  assert.match(s,/<span class="ax-pc max">10% left/);
  assert.match(s,/<i class="" style="width:100%"/);
  assert.match(s,/<i class="" style="width:50%"/);
  assert.match(s,/<i class=" max" style="width:10%"/);
  assert.match(s,/<span class="ax-seg none"><\/span>/);
  assert.match(tip(s),/2,500 of 5,000 left · 50% left/);
  assert.match(s,/<i class=" hi" style="width:20%"/);
  assert.match(s,/<i class=" max" style="width:10%"/);
});
