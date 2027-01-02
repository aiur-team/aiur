import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { feedback } from './feedback.mjs'
import { answer, first, heard, parsed, setup } from './test-services.mjs'

const donor = {id:57,type:'User'}
const owner = {id:1020682,type:'User',login:'untrusted'}
const head = 'a'.repeat(40), base = 'b'.repeat(40)
const pr = {
  number:123, state:'open', merged:false, auto_merge:null, user:donor,
  base:{ref:'v1',sha:base,repo:{id:1241902373,full_name:'aiur-team/aiur'}},
  head:{ref:'donate/9065',sha:head,repo:{id:80,fork:true,owner:donor}},
}
const sample = {
  id:1, user:owner, commit_id:head, state:'CHANGES_REQUESTED', updated_at:'2026-12-20T10:00:00Z',
  body:'untrusted', html_url:'https://untrusted.invalid/',
}
function read({reviews=[],inline=[],notes=[],before={},after={}}={}) {
  let reads = 0
  return path => {
    if (path === 'pulls/123') return {...pr, comments:notes.length, review_comments:inline.length,
      ...before, ...(reads++ ? after : {})}
    if (path === 'pulls/123/reviews?per_page=100') return reviews
    if (path === 'pulls/123/comments?per_page=100') return inline
    if (path === 'issues/123/comments?per_page=100') return notes
    throw Error('unexpected path')
  }
}
/** @param v1 - The newest V1 commit. GitHub keeps the older base that it recorded for the PR. */
const check = (patch, v1 = base) => feedback({issue:9065}, donor, read(patch), 123, head, v1)

test('only the owner account’s latest submitted review on this revision determines state', async () => {
  assert.equal((await check()).state, 'NONE')
  for (const state of ['APPROVED','CHANGES_REQUESTED','COMMENTED','DISMISSED']) {
    const reviews = [sample, {...sample,id:2,state}, {...sample,id:3,state:'APPROVED',commit_id:base},
      {...sample,id:4,state:'PENDING'}]
    const result = await check({reviews})
    assert.equal(result.state, state)
    assert.equal(result.owner.review.url,'https://github.com/aiur-team/aiur/pull/123#pullrequestreview-2')
  }
})

test('current inline replies, old threads and top-level notes are distinct from formal reviews', async () => {
  const inline = [{...sample,in_reply_to_id:72},{...sample,id:2,commit_id:base},{...sample,id:3,original_commit_id:base}]
  const reviews = [
    {...sample,user:{id:87,type:'User'},author_association:'CONTRIBUTOR'},
    {...sample,id:2,user:{...owner,type:'Bot'}}, {...sample,id:3,user:null}, {...sample,id:4,performed_via_github_app:{}},
  ]
  const result = await check({reviews,inline,notes:[sample]})
  assert.equal(result.state,'NONE')
  assert.equal(result.owner.review,null)
  assert.deepEqual(result.advisory,{contributor:1,other:3})
  assert.match(result.owner.inline[0].url, /#discussion_r1$/)
  assert.match(result.owner.unbound[0].url, /#discussion_r2$/)
  assert.deepEqual(result.owner.unbound.map(r=>r.id),[2,3])
  assert.match(result.owner.notes[0].url, /#issuecomment-1$/)
  assert.doesNotMatch(JSON.stringify(result), /untrusted|login|body/)
  const edit = await check({inline,notes:[{...sample,updated_at:'2026-12-20T10:00:01Z'}]})
  assert.notDeepEqual(edit.owner.notes,result.owner.notes)
})

test('either PR read rejects a moved, retargeted, auto-merging or mismatched donation', async () => {
  for (const after of [
    {number:124}, {merged:true}, {state:'closed'}, {auto_merge:{}}, {user:owner},
    {base:{...pr.base,repo:{...pr.base.repo,id:9}}}, {base:{...pr.base,ref:'main'}},
    {head:{...pr.head,ref:'donate/7'}}, {head:{...pr.head,repo:null}},
    {head:{...pr.head,repo:{...pr.head.repo,owner}}}, {head:{...pr.head,repo:{...pr.head.repo,fork:false}}},
    {head:{...pr.head,sha:base}}, {base:{...pr.base,sha:head}}, {comments:1},
  ]) {
    await assert.rejects(check({before:after}))
    await assert.rejects(check({after}))
  }
  await assert.rejects(check({after:{head:{...pr.head,repo:{...pr.head.repo,id:99}}}}))
})

test('a landing on V1 leaves the review of an unchanged draft readable', async () => {
  const reviews = [sample, {...sample,id:2,state:'APPROVED',commit_id:'e'.repeat(40)}]
  const before = await check({reviews,inline:[sample],notes:[sample]})
  assert.deepEqual([before.state,before.owner.review.id,before.base],['CHANGES_REQUESTED',1,base])
  for (const landed of ['c'.repeat(40),'d'.repeat(40)]) {
    assert.deepEqual(await check({reviews,inline:[sample],notes:[sample]},landed),before)
    // A review of an earlier head stays history.
    const old = await check({reviews:[reviews[1]]},landed)
    assert.deepEqual([old.state,old.owner.review],['NONE',null])
    const moved = {base:{...pr.base,sha:landed}}
    await assert.rejects(check({after:moved},landed),/Review changed/)
    assert.equal((await check({before:moved},landed)).base,landed)
    for (const wrong of [{base:{...pr.base,ref:'main'}}, {base:{...pr.base,sha:head}}, {base:{...pr.base,sha:undefined}},
      {head:{...pr.head,sha:landed}}, {auto_merge:{}}]) {
      await assert.rejects(check({before:wrong},landed),/Use your open donor fork PR/)
      await assert.rejects(check({after:wrong},landed),/Use your open donor fork PR/)
    }
    // Each page that is missing or cut off.
    const answer = read({reviews}), lists = ['pulls/123/reviews','pulls/123/comments','issues/123/comments'].map(path=>path+'?per_page=100')
    const reading = get => feedback({issue:9065},donor,get,123,head,landed)
    for (const gone of ['pulls/123',...lists])
      await assert.rejects(reading(path => { if (path === gone) throw Error('404'); return answer(path) }),/Review unavailable/)
    for (const cut of lists) for (const rows of [null,Array.from({length:100},(_,i)=>({...sample,id:i+1}))])
      await assert.rejects(reading(path => path === cut ? rows : answer(path)),/Incomplete review history/)
    await assert.rejects(check({before:{review_comments:1}},landed),/Review changed or incomplete/)
  }
})

test('after a landing an old checkout still cannot revise, verify or share, and its review stays readable', t => {
  const w = setup(t), a = w.checkout('a',first.issue), pr = [first.issue,701]
  w.branch(a,first.issue)
  const commit = () => { a.git('add','.'); a.git('commit','-m','fixture'); return a.git('rev-parse','HEAD') }
  w.write(join(a.cwd,first.files[0]),'// fixture\n')
  const env = Object.assign(a.env,{PUBLISHED:commit(),FILES:JSON.stringify(first.files)})
  assert(a.run('request',...pr,'--post').ok)
  assert.equal(w.deskAt({...env},'take',w.requests(first.issue)[0]).value.result,'confirmed')
  w.publish()
  const revise = ['revise',...pr,'--spare-only']
  assert(a.run(...revise).ok)
  w.write(join(a.cwd,first.files[0]),'// answer\n')
  commit()
  for (const action of ['verify','ready']) assert(a.run(action,first.issue).ok,action)
  // V1 moves, the checkout learns of it, and the page and claims are published again.
  const git = (...args) => a.git('-C',w.seed,...args)
  w.write(join(w.seed,'landed'),'x')
  git('add','.')
  git('commit','-m','landed')
  env.BASE = w.common.BASE = git('rev-parse','HEAD')
  w.publish()
  w.set({base:env.BASE})
  a.git('fetch','--quiet')
  for (const action of ['verify','ready']) assert.match(a.run(action,first.issue).text,/The V1 branch moved/)
  assert(a.run('stop').ok)
  a.git('reset','--hard','--quiet',env.PUBLISHED)
  assert.match(a.run(...revise).text,/The V1 branch moved/)
  const seen = a.run('review',...pr)
  assert(seen.ok,seen.text)
  const {state,head} = parsed(seen.stdout,seen.text)
  assert.deepEqual([state,head],['CHANGES_REQUESTED',env.PUBLISHED])
})

test('missing, duplicate, unrecognized or potentially partial feedback is never a clean review', async () => {
  for (const patch of [{reviews:Array.from({length:100},(_,i)=>({...sample,id:i+1}))},
    {reviews:[sample,sample]}, {reviews:[{...sample,state:'untrusted'}]}, {inline:[{...sample,id:'1'}]},
    {notes:[{...sample,updated_at:'untrusted'}]}]) await assert.rejects(check(patch))
  await assert.rejects(feedback({issue:9065},donor,() => { throw Error('untrusted') },123,head,base),
    error => !error.message.includes('untrusted'))
})

function watch(...snapshots) {
  const file = join(import.meta.dirname,'review.sh')
  return spawnSync('bash',['-c',[
    'poll=0', 'snapshots=("${@:2}")',
    'sleep() { ((++poll < ${#snapshots[@]})); }',
    'node() {',
    '  if [[ "$1" == "-e" ]]; then command node "$@"; return; fi',
    '  [[ "$2 $3 $4" == "review 9065 123" ]] || return 2',
    '  echo "${snapshots[poll]}"',
    '}',
    'source "$1" 9065 123 --watch',
  ].join('\n'),'fixture',file,...snapshots.map(s=>JSON.stringify(s))], {encoding:'utf8',timeout:5000})
}

test('the foreground watcher ignores advisory churn and exits on an owner reply using a mock clock', async () => {
  const first = await check()
  const stranger = await check({notes:[{...sample,user:null}]})
  const note = await check({notes:[sample]})
  const demo = watch(first,stranger,note)
  assert.equal(demo.status,0,demo.stderr)
  assert.deepEqual(demo.stdout.trim().split('\n').map(s=>JSON.parse(s)),[first,note])
  // V1 moves during the watch, and the owner answers after that.
  const landed = watch(first,await check({},'c'.repeat(40)),await check({notes:[sample]},'d'.repeat(40)))
  assert.equal(landed.status,0,landed.stderr)
  assert.deepEqual(landed.stdout.trim().split('\n').map(s=>JSON.parse(s)),[first,note])
  const changed = watch(first,{...note,head:'c'.repeat(40)})
  assert.equal(changed.status,1)
  assert.match(changed.stderr,/Revision changed/)
  const bounded = watch(...Array(10).fill(first))
  assert.equal(bounded.status,0,bounded.stderr)
  assert.match(bounded.stderr,/Watch ended/)
})

test('only the complete SQLite warning on stderr is left out, once', () => {
  const line = '(node:12) ExperimentalWarning: SQLite is an experimental feature and might change at any time\n'
  const known = line+'(Use `node --trace-warnings ...` to show where the warning was created)\n', text = '#10153 hold\n'
  assert.equal(heard(known+text),text)
  assert.equal(heard(text+known),text)
  for (const other of [line,known.replace('created)','created) PRIVATE'),known.replace('...','x'),known.replace('SQLite','Type Stripping'),
    '(node:12) DeprecationWarning: old\n','\n',' ']) assert.equal(heard(other+text),other+text)
  assert.equal(heard(known+known+text),known+text)
  assert.equal(answer(1,known+text).said,known+text)
  const both = answer(1,text,known)
  assert.deepEqual([both.said,both.text],[text,known+text])
  assert.throws(() => answer(0,'half',known),error => error.message.includes(known+'half'))
})
