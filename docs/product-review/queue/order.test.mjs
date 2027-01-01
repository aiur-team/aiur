import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')
const page = JSON.parse(read('queue.json'))
const doc = read('README.md')
const input = JSON.parse(read('sources.json'))

test('every open ticket has a single public position and a scope record', () => {
  const issues = input.issues.map(([id]) => String(id))
  assert.equal(page.order.length, issues.length)
  assert.deepEqual([...page.order].sort(), issues.sort())
  assert.deepEqual(Object.keys(page.donations).sort(), issues)
  assert.equal(page.revision, input.revision)
  assert.equal(page.base, input.base)
})

test('each queue row shows its captured worker role, complexity, lane and feature without borrowing a neighbor’s labels', () => {
  const rows=doc.split('\n').filter(line=>/^\| \*\*\d+\*\* · W/.test(line))
  for (const [index,id] of page.order.entries()) {
    const labels=input.issues.find(([n])=>String(n)===id)[2]
    const expected=labels.filter(label=>/^(role|complexity|lane|feature):/.test(label)).sort()
    const actual=[...rows[index].matchAll(/`((?:role|complexity|lane|feature):[a-z0-9-]+)`/g)].map(m=>m[1]).sort()
    assert.deepEqual(actual,expected,id)
  }
})

test('the same open work appears once in the graph, queue and human view', () => {
  const graph = page.waves.flat().map(String)
  assert.deepEqual(graph.sort(), [...page.order].sort())
  const rows = doc.split('\n').filter(line => /^\| \*\*\d+\*\* · W/.test(line))
  assert.equal(rows.length, page.order.length)
  assert.doesNotMatch(doc, /## Next scoped work|## Donor tasks/)
  for (const [i,id] of page.order.entries()) {
    const item = page.donations[id]
    const wave = page.waves.findIndex(w => w.map(String).includes(id)) + 1
    assert.ok(rows[i].startsWith('| **' + (i + 1) + '** · W' + wave + ' | [#' + id + ']'), id)
    assert.equal(item.holds.length > 0, page.holds.includes(id), id)
    for (const path of item.files) assert.ok(rows[i].includes('`' + path + '`'), path)
    if (!item.files.length) assert.ok(page.holds.includes(id), id)
    for (const link of item.reports ?? []) assert.ok(rows[i].includes(link), link)
    if (item.question) assert.ok(rows[i].includes('Independent check'), id)
  }
  assert.equal(page.availability.queued, graph.length)
  if (page.mode === 'planning') assert.equal(page.availability.claimable, 0)
})

test('a report does not release files or take another position', () => {
  const reported = page.order.filter(id => page.donations[id].reports?.length)
  assert.ok(reported.length > 0)
  for (const id of reported) {
    const reports = page.donations[id].reports
    assert.equal(new Set(reports).size, reports.length)
    for (const link of reports) {
      assert.ok(link.startsWith('https://github.com/aiur-team/aiur/issues/' + id + '#issuecomment-'))
      assert.match(link, /#issuecomment-[1-9]\d+$/)
    }
  }
  assert.match(doc, /same turn/)
  assert.match(doc, /file hold/i)
  assert.match(doc, /changed inputs/i)
  assert.match(read('PICKUP.md'), /issue, question, inputs and result/)
})

test('a closed partner is held until handback, without a second place in the queue', async () => {
  const { projectPairs } = await import('./start.mjs')
  const open = new Set([11,12,14])
  const current = projectPairs([[11,13],[13,14],[11,12]],open)
  assert.deepEqual(current.conflicts, [[11,12]])
  assert.deepEqual(current.waiting.get(11), [13])
  assert.deepEqual(current.waiting.get(14), [13])
  assert.equal(current.waiting.has(12), false)
  assert.equal(current.waiting.has(13), false)
  // The lead removes an edge only after the same desk reports a handback.
  assert.equal(projectPairs([[11,12]],open).waiting.size, 0)
  assert.throws(() => projectPairs([[11,11]],open))
})

test('the capacity breakdown counts only selected work, including checks and empty batches', async () => {
  const { describeBatch } = await import('./start.mjs')
  const rows = [
    {n:19,available:true,priority:1,state:'code'},
    {n:20,available:true,priority:2,state:'code'},
    {n:21,available:true,priority:3,state:'check'},
    {n:22,available:false,priority:4,state:'code'}
  ]
  assert.match(describeBatch([19,21],rows),/Implementation 1 · Integration checks 1 · By priority P1 · 1 \/ P2 · 0 \/ P3 · 1 \/ P4 · 0$/)
  assert.match(describeBatch([],rows),/Implementation 0 · Integration checks 0/)
  for (const invalid of [[20,20],[22],[99]]) assert.throws(() => describeBatch(invalid,rows))
  assert.match(doc,/These counts overlap/)
  assert.match(read('PICKUP.md'),/One confirmed writer per checkout/)
})

test('the PR file inventory follows each current V1 head, including renamed paths', () => {
  const current = input.pulls.filter(([,target]) => target === 'v1')
  assert.deepEqual(Object.keys(input.pullFiles).sort(),current.map(([n]) => String(n)).sort())
  for (const [n,,head] of current) {
    const {sha,paths,tickets} = input.pullFiles[n]
    assert(Array.isArray(tickets))
    const review = doc.split('\n').find(line => line.startsWith('| [#' + n + '](https://github.com/aiur-team/aiur/pull/'))
    assert(review, 'missing PR #' + n)
    for (const issue of tickets) {
      assert(review.includes('/issues/' + issue + ')'))
      if (page.order.includes(String(issue))) assert(page.holds.includes(String(issue)))
    }
    assert.equal(sha,head)
    assert.equal(new Set(paths).size,paths.length)
    for (const id of page.order.filter(n => !page.holds.includes(n))) {
      assert(!page.donations[id].files.some(file => paths.includes(file)), 'open PR overlaps #' + id)
    }
  }
})

// Run from the trusted V1 checkout, as for replay.mjs. The journal here is synthetic.
test('publication catches missing holds without storing a second set of claims or changing rank', async () => {
  const { pathToFileURL } = await import('node:url')
  const { readQueue } = await import(new URL('group-scheduler/examples/queue.mts',pathToFileURL(process.cwd() + '/components/')))
  const { publicationGaps } = await import('./start.mjs')
  const order = ['10153','22','23','24']
  const candidate = { queue:page.queue,project:page.project,mode:'planning',revision:'desk-test',base:page.base,order,
    conflicts:[['22','23']],holds:['22'],dependencies:{},priorities:{10153:1,22:1,23:1,24:2},
    donations:Object.fromEntries(order.map(id => [id,{files:['file-' + id]}])) }
  const prior = structuredClone(candidate)
  const row = (workKey,scopes,status='acknowledged',live=true) => ({workKey,scopes,status,live})
  let reads = 0
  const check = outstanding => publicationGaps(candidate,page.base,{snapshot() { reads++; return {outstanding} }},readQueue)
  // A claimed check, an expired partner and non-ticket files all matter, even after a return.
  assert.deepEqual(check([row('10153',['other']),row('22',['file-22'],'reserved',false),
    row('unlisted',['file-24'],'returned')]), [10153,23,24])
  assert.equal(reads,1)
  const empty = {snapshot:()=>({outstanding:[]})}
  const observed = {...candidate,claims:[]}
  assert.deepEqual(publicationGaps(observed,page.base,empty,readQueue,[]),[])
  assert.throws(() => publicationGaps(observed,page.base,empty,readQueue))
  assert.throws(() => publicationGaps(observed,page.base,empty,readQueue,[{issue:23}]))
  assert.throws(() => publicationGaps(candidate,page.base,empty,readQueue,[{issue:23}]))
  assert.deepEqual(check([row('400',['file-10153'],'acknowledged',false)]),[10153])
  assert.deepEqual(check([row('400',['other'])]),[])
  assert.deepEqual(check([]),[])
  assert.deepEqual(candidate,prior)
  assert.throws(() => check(undefined))
  assert.throws(() => check([row('22',[])]))
  assert.throws(() => check([row('22',['file-22'],'unexpected')]))
  assert.throws(() => publicationGaps(candidate,'wrong',{snapshot:()=>({outstanding:[]})},readQueue))
  assert.throws(() => publicationGaps(candidate,page.base,{snapshot(){ throw Error('read interrupted') }},readQueue))
  assert.throws(() => publicationGaps({...candidate,mode:'open'},page.base,{snapshot:()=>({outstanding:[]})},readQueue))
})

test('the planning projection binds the public fields to this observation and never opens pickup', async () => {
  const { createHash } = await import('node:crypto')
  const { pathToFileURL } = await import('node:url')
  const { pickupQueue } = await import(new URL('donate/queue.ts',pathToFileURL(process.cwd() + '/components/')))
  const { checkProjection } = await import('./start.mjs')
  const digest = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  const issue = Number(page.holds.find(id => page.donations[id].files.length > 0))
  const row = { issue, op:'a'.repeat(64), packetDigest:'b'.repeat(64), generation:'2',
    files:[page.donations[issue].files[0]], expiresAtMs:5 }
  const recorded = [row]
  const before = structuredClone(page)
  const check = (rows, hash=digest(rows)) => checkProjection(page,rows,hash,pickupQueue)
  assert.deepEqual(check(recorded),recorded)
  assert.deepEqual(check([]),[])
  assert.throws(() => check([],digest(recorded)))
  assert.throws(() => check([{...row,holder:'example'}]))
  assert.throws(() => check([{...row,op:'not a public identifier'}]))
  assert.throws(() => check([{...row,files:['unaccounted.ts']}]))
  assert.throws(() => check([row,row]))
  assert.throws(() => checkProjection({...page,holds:[]},recorded,digest(recorded),pickupQueue))
  assert.throws(() => checkProjection({...page,mode:'pickup'},recorded,digest(recorded),pickupQueue))
  assert.deepEqual(page,before)
  assert.equal(page.availability.claimable,0)
  if (input.claimsDigest) assert.deepEqual(checkProjection(page,page.claims,input.claimsDigest,pickupQueue),page.claims)
})

test('ordinary replay leaves the entire destination untouched during pickup', async () => {
  const { mkdtempDisposableSync, readdirSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const { spawnSync } = await import('node:child_process')
  using dir = mkdtempDisposableSync(join(tmpdir(),'aiur-planning-'))
  const file = join(dir.path,'queue.json')
  const replay = () => spawnSync(process.execPath,[fileURLToPath(new URL('replay.mjs',import.meta.url)),dir.path],{encoding:'utf8'})
  const live = JSON.stringify({...page,mode:'pickup',claims:[{issue:123}]})
  writeFileSync(file,live)
  const stopped = replay()
  assert.equal(readFileSync(file,'utf8') === live,true,'the trial page changed')
  assert.deepEqual(readdirSync(dir.path),['queue.json'])
  assert.notEqual(stopped.status,0)
  assert.match(stopped.stderr,/pause planning updates/)
  writeFileSync(file,read('queue.json'))
  const ordinary = replay()
  assert.equal(ordinary.status,0,ordinary.stderr)
  assert.equal(readFileSync(file,'utf8') === read('queue.json'),true,'planner lost a public reservation')
})

test('parallel markers stay on the original selected rows and respect file rules', async () => {
  const { selectionNote } = await import('./start.mjs')
  const result = { selected:[41,7], maintainerOnly:[7] }
  assert.equal(selectionNote(result,41),'<br>**Parallel** · Contributor files')
  assert.equal(selectionNote(result,7),'<br>**Parallel** · Maintainer files')
  assert.equal(selectionNote(result,8),'')
  assert.equal(selectionNote({selected:[],maintainerOnly:[]},7),'')
  assert.deepEqual(result.selected,[41,7])

  const rows = doc.split('\n').filter(line => /^\| \*\*\d+\*\* · W/.test(line))
  const selected = rows.filter(line => line.includes('**Parallel**'))
  const total = doc.match(/the Scheduler selected \*\*(\d+)\*\* independent tickets?/)
  assert.equal(selected.length, Number(total[1]))
  for (const line of selected) {
    const n = page.order[rows.indexOf(line)]
    assert(!page.holds.includes(n))
    assert.match(line,/\*\*Parallel\*\* · (Maintainer|Contributor) files/)
    if (line.includes('Maintainer files')) assert(page.donations[n].ownerAction)
  }
})

test('the project reader rechecks the independently recorded files, deliveries and open PRs', async () => {
  const { pathToFileURL } = await import('node:url')
  const root = pathToFileURL(process.cwd() + '/components/')
  const { planTeam } = await import(new URL('group-scheduler/examples/maintainers.mts',root))
  const { projectPass } = await import('./start.mjs')
  const scopes = JSON.parse(read('scopes.json'))
  const { reviewFacts } = await import('./start.mjs')
  const pulls = reviewFacts(input)
  const pass = async (current, others=pulls, desk=page.claims) => {
    const { batch,off } = await projectPass(root,current,scopes,others,desk)
    const result = planTeam(batch,[],1)
    assert.equal(result.problem,undefined)
    return {selected:result.choices.map(c => c.number),off}
  }
  const clean = await pass(page)
  assert.equal(clean.off.size,0)
  const marked = doc.split('\n').filter(row => row.startsWith('| **') && row.includes('**Parallel**'))
    .map(row => Number(row.match(/\/issues\/(\d+)/)[1]))
  assert.deepEqual(clean.selected,marked)
  if (!marked.length) return
  const [first] = marked
  const one = structuredClone(page)
  const files = one.donations[first].files
  files.push('components/example/moved.ts')
  const moved = await pass(one)
  assert.equal(moved.off.get(first),'check published files')
  assert(!moved.selected.includes(first))
  const two = structuredClone(page)
  two.donations[first].needs[9000123] = 9000124
  const wrong = await pass(two)
  assert.equal(wrong.off.get(first),'check prerequisite receipts')
  assert(!wrong.selected.includes(first))
  const occupied = [scopes[first].files[0]]
  // A new unlinked PR, and a desk reservation unseen by the published page, each hold this path.
  const extra = await pass(page,[...pulls,{number:9000125,files:occupied}])
  assert(!extra.selected.includes(first))
  const late = await pass(page,pulls,[...page.claims,{issue:first,files:scopes[first].files}])
  assert(!late.selected.includes(first))
  assert.deepEqual((await pass(page,pulls.toReversed())).selected,marked)
})

test('a PR linked to a later or held job preserves its approved scope and its coordination edge', async () => {
  const { pathToFileURL } = await import('node:url')
  const root = pathToFileURL(process.cwd() + '/components/')
  const { planTeam } = await import(new URL('group-scheduler/examples/maintainers.mts',root))
  const { projectPass } = await import('./start.mjs')
  const head = 'b'.repeat(40), x='components/demo/x.ts', y='components/demo/y.ts', z='components/demo/z.ts'
  const scope = (...files) => ({files,needs:{}})
  const prior = {number:41,head,files:[y],tickets:[2]}
  async function first({ order=['1','2','3'], holds=['2'], pulls=[prior], files=[x,y], conflicts=[] }={}) {
    const donations={1:scope(x),2:scope(...files),3:scope(z)}
    const page={queue:'demo/v1',project:'demo',base:'a'.repeat(40),revision:'rev',taken:'time',
      priorities:{1:1,2:1,3:1},claims:[],dependencies:{},order,holds,conflicts,donations}
    const {batch,off}=await projectPass(root,page,donations,pulls)
    assert.equal(off.size,0)
    const result=planTeam({...batch,newWork:1},[],1)
    assert.equal(result.problem,undefined)
    return result.choices.map(c=>c.number)
  }
  for (const order of [['1','2','3'],['2','1','3']]) {
    assert.deepEqual(await first({order}),[3])
    assert.deepEqual(await first({order,holds:[]}),[3])
  }
  assert.deepEqual(await first({files:[y],conflicts:[['1','2']]}),[3])
  assert.deepEqual(await first({files:[y]}),[1])
  assert.deepEqual(await first({pulls:[]}),[1])
  assert.deepEqual(await first({pulls:[{...prior,tickets:[]}]}),[1])
  assert.deepEqual(await first({pulls:[{...prior,files:[x,y],tickets:[]}]}),[3])
  assert.deepEqual(await first({holds:['1','2','3']}),[])
})


test('the live PR inventory follows work links even when the head is unchanged and keeps both sides of a rename', async () => {
  const { pathToFileURL } = await import('node:url')
  const { pullInventory,reviewFacts,projectRows } = await import('./start.mjs')
  const root = pathToFileURL(process.cwd() + '/components/')
  const sha = 'b'.repeat(40), head = { sha,ref:'aiur/12-planning' }, file = { status:'renamed',filename:'new',previous_filename:'old' }
  const row = { number:46,head,title:'Closes #13',body:'Fixes #12 and #18. Background #20',changed:1,files:[file] }
  const read = (...rows) => pullInventory(root,rows)
  const pullFiles = await read(row)
  assert.deepEqual(pullFiles[46],{ sha,paths:['new','old'],tickets:[12,13,18] })
  assert.deepEqual((await read({...row,body:'Background #18'}))[46].tickets,[12,13])
  const pulls = [[46,'v1',sha],[50,'main',sha]]
  const active = reviewFacts({ pulls,pullFiles })
  assert.deepEqual(active,[{ number:46,head:sha,files:['new','old'],tickets:[12,13,18] }])
  const queue = {order:['12','13','15'],holds:['12','13','15']}
  const {issues} = projectRows(queue,{},[...active,{...active[0],number:12,tickets:[13]}])
  assert.deepEqual(issues.map(({number,clear,pull}) => [number,clear,pull?.number]),[[12,null,46],[13,null,12]])
  assert.throws(() => reviewFacts({pulls,pullFiles:{}}))
  assert.throws(() => reviewFacts({pulls,pullFiles:{46:{...pullFiles[46],sha:'a'.repeat(40)}}}))
  assert.throws(() => projectRows(queue,{},[{...active[0],head:''}]))
  await assert.rejects(read(row,row))
  for (const change of [{changed:2},{changed:2,files:[file,file]},{files:[]},{files:[{...file,previous_filename:undefined}]},{files:[{...file,status:'pending'}]}]) {
    await assert.rejects(read({...row,...change}))
  }
})

test('a lost reply reuses saved planning bytes even when the next lists arrive in a different order', async () => {
  const { planCapture, planningInputs, pageStamp } = await import('./capture.mjs')
  const { pathToFileURL } = await import('node:url')
  const root = pathToFileURL(process.cwd() + '/components/')
  const { observePlanning, publishPlanning } = await import(new URL('group-queue/examples/planning-refresh.mts',root))
  const base = 'a'.repeat(40), head = 'd'.repeat(40)
  const local = { 'work.txt':'first then second', 'scopes.json':'{}' }
  const seen = {
    revision:'day.1', taken:'2027-01-01 08:00:00 UTC', base,
    issues:[[1,'First',['a','b'],[2],false,0,'now'],[2,'Second',[],[],false,0,'now']],
    closed:{1:[3]}, pulls:[[7,'v1',head],[8,'main',head]],
    pullFiles:{7:{sha:head,paths:['before','now','other'],tickets:[1]}},
    changes:{7:{changed:2,files:[{filename:'now',status:'renamed',previous_filename:'before'},{filename:'other',status:'added'}]}},
    claimsDigest:'e'.repeat(64), reports:{1:[6]}, followUpLandings:{}
  }
  const first = planCapture(seen,local)
  const next = structuredClone(seen)
  next.revision = 'day.2'
  next.taken = '2027-01-01 08:01:00 UTC'
  next.issues[0][2].reverse()
  next.issues.reverse()
  next.pulls.reverse()
  next.changes[7].files.reverse()
  const retry = planCapture(next,local,first)
  assert.equal(JSON.stringify(retry),JSON.stringify(first))
  assert.equal(planCapture(next,local).observation,first.observation)
  const coordination = structuredClone(seen)
  coordination.issues.push([10447,'Handoffs',[],[],false,0,'posted'])
  const saved = planCapture(coordination,local)
  coordination.issues.at(-1)[6]='another comment'
  assert.deepEqual(planCapture(coordination,local,saved),saved)
  coordination.issues.at(-1)[1]='Changed handoff'
  assert.notEqual(planCapture(coordination,local).observation,saved.observation)
  const snapshot = planningInputs(first)
  assert.deepEqual(snapshot.issues.rows.find(r => r.number===1).needs,[{number:2,open:true},{number:3,open:false}])
  assert.equal(snapshot.pulls.rows.length,1)
  assert.equal(snapshot.pulls.rows[0].changed,2)
  const bytes = JSON.stringify(first)
  const stamp = pageStamp(first.revision,{'queue.json':'one','sources.json':bytes})
  let there = null, writes = 0, receipts = 0, firstRead = true
  const host = {
    heads:async () => ({base,branch:'p'+writes,mode:'planning'}), inputs:async () => planningInputs(retry),
    build:async () => pageStamp(retry.revision,{'sources.json':JSON.stringify(retry),'queue.json':'one'}),
    exclusive:fn => fn(), deskGaps:() => [],
    publish:async page => { writes++;there=page;throw Error('no reply') },
    readback:async () => {
      if (writes && firstRead) {firstRead=false;throw Error('read interrupted')}
      return there
    },
    acknowledge:async () => {receipts++}
  }
  assert.equal((await publishPlanning(await observePlanning(host),host)).status,'unconfirmed')
  assert.deepEqual(there,stamp)
  assert.equal((await publishPlanning(await observePlanning(host),host)).status,'current')
  assert.deepEqual([writes,receipts],[1,1])
  assert.notEqual(pageStamp(first.revision,{'queue.json':'two','sources.json':bytes}).digest,stamp.digest)
  for (const change of [
    r => r.issues[0][1]='A new title', r => r.closed[1]=[4], r => r.pullFiles[7].tickets=[2],
    r => r.changes[7].files[1].status='modified', r => r.claimsDigest='c'.repeat(64),
    r => r.reports[1].push(8), r => r.base='b'.repeat(40), r => r.pulls[1][1]='other'
  ]) {
    const moved = structuredClone(seen)
    moved.revision='day.2'
    change(moved)
    assert.notEqual(planCapture(moved,local,first).observation,first.observation)
  }
  assert.notEqual(planCapture(next,{...local,'work.txt':'second then first'},first).observation,first.observation)
  const moved = structuredClone(first)
  moved.pullFiles[7].tickets=[2]
  // A title change links a new issue without a new commit or diff.
  assert.equal((await publishPlanning({heads:await host.heads(),inputs:snapshot},{...host,inputs:async()=>planningInputs(planCapture({...moved,revision:'day.2'},local))})).status,'withheld')
  assert.equal(writes,1)
  for(const edit of [r=>r.changes[7].changed++,r=>r.changes[7].files.pop(),r=>delete r.changes[7].files[0].previous_filename,
    r=>r.closed[1].push(2),r=>r.issues.push(r.issues[0]),r=>delete r.pullFiles[7]]) {
    const bad=structuredClone(seen)
    edit(bad)
    assert.throws(()=>planCapture(bad,local))
  }
})

test('a ticket that must follow a live PR never advertises a free writer', async () => {
  const { observeCapacity, workState } = await import('./start.mjs')
  const { pathToFileURL } = await import('node:url')
  const root = pathToFileURL(process.cwd() + '/components/')
  const order = ['10488','10456','41']
  const scopes = Object.fromEntries(order.map(id => [id, { files:['components/demo/ticket-' + id + '.ts'], needs:{} }]))
  const donations = Object.fromEntries(order.map(id => [id, {
    ...scopes[id], offered:true, title:'Ticket ' + id, scope:'Reader', outcome:'Check the replay', holds:id==='10456'?['PR #10587']:[]
  }]))
  const example = { ...page, order, claims:[], holds:['10456'], conflicts:[['10456','10488']], donations,
    availability:{...page.availability,queued:3}, dependencies:{}, priorities:{10488:1,10456:1,41:2}, waves:[order] }
  const before = structuredClone(example)
  const pulls = [{number:10587,head:'a'.repeat(40),tickets:[10456],files:scopes[10456].files}]
  const capacity = await observeCapacity(root,example,scopes,pulls)
  assert.deepEqual(capacity.selected,[41])
  assert.deepEqual(capacity.waiting,{10488:'must follow #10456'})
  const row = {n:10488,state:'code',who:'available worker'}
  assert.equal(workState(capacity,row,s => s.replace('#10456','[linked]')),'code · **Waiting** · must follow [linked]')
  assert.equal(workState(capacity,{...row,n:41}),'code · available worker<br>**Parallel** · Contributor files')
  assert.equal(workState(capacity,{n:10456,state:'review',who:'project reviewer'}),'review · project reviewer')
  assert.deepEqual(example,before)
  const clear = await observeCapacity(root,example,scopes,[])
  assert.deepEqual(clear.waiting,{})
  assert.deepEqual(clear.selected,[10488,41])
  assert.match(workState(clear,row),/Parallel/)
  const none = await observeCapacity(root,{...example,holds:order},scopes,pulls)
  assert.deepEqual(none.waiting,{})
})

test('ticket rows show the exact title and the direct dependents in queue order', () => {
  const rows = doc.split('\n').filter(line => /^\| \*\*\d+\*\* · W/.test(line))
  const ids = column => [...column.matchAll(/\[#(\d+)\]\(https:\/\/github\.com\/aiur-team\/aiur\/issues\/\d+\)/g)].map(match => match[1])
  for (const [i, id] of page.order.entries()) {
    const columns = rows[i].split(' | ')
    assert.ok(columns[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&').endsWith(page.donations[id].title.replaceAll('|', '\\|')), id)
    const incoming = page.dependencies[id] ?? []
    const users = page.order.filter(key => page.dependencies[key]?.includes(Number(id)))
    const lines = columns[3].split('<br>')
    assert.deepEqual(ids(lines.shift()), incoming.map(String), id)
    for (const [label, single] of [['Last open input for', true], ['Other inputs remain for', false]]) {
      const wanted = users.filter(key => (page.dependencies[key].length === 1) === single)
      const found = lines.filter(line => line.startsWith(label + ' · '))
      assert.equal(found.length, Number(!!wanted.length), id)
      assert.deepEqual(ids(found.join('')), wanted, id)
    }
    assert.deepEqual(ids(lines.join('')).sort(), [...users].sort(), id)
  }
})

test('a PR arriving before publication requires a fresh pass and only its actual paths hold jobs', async () => {
  const { pathToFileURL } = await import('node:url')
  const { planCapture, planningInputs, pageStamp } = await import('./capture.mjs')
  const { projectPass, reviewFacts } = await import('./start.mjs')
  const root = pathToFileURL(process.cwd() + '/components/')
  const { observePlanning, publishPlanning } = await import(new URL('group-queue/examples/planning-refresh.mts',root))
  const { planTeam } = await import(new URL('group-scheduler/examples/maintainers.mts',root))
  const base = 'a'.repeat(40), head = 'b'.repeat(40), ids = [1,2,3,4]
  const scopes = Object.fromEntries(ids.map(n => [n,{files:['components/demo/' + n + '.ts'],needs:{}}]))
  const local = { 'scopes.json':JSON.stringify(scopes), 'work.txt':'1 2 3 4' }
  const initial = planCapture({
    base,revision:'day.1',taken:'2027-01-01 10:00:00 UTC',closed:{},reports:{},followUpLandings:{},
    issues:ids.map(n => [n,'Job '+n,[],[],false,0,'now']),pulls:[],pullFiles:{},changes:{},claimsDigest:'c'.repeat(64)
  },local)
  for (const moved of [false,true]) {
    const path = 'components/demo/other.ts', old = scopes[2].files[0]
    const file = moved ? { filename:path,status:'renamed',previous_filename:old } : { filename:path,status:'added' }
    const latest = planCapture({
      ...initial,revision:'day.2',taken:'2027-01-01 10:01:00 UTC',pulls:[[7,'v1',head]],
      pullFiles:{7:{sha:head,paths:moved ? [old,path] : [path],tickets:[]}},changes:{7:{changed:1,files:[file]}}
    },local,initial)
    let current = initial, there = null, builds = 0, writes = 0, acknowledgements = 0
    const selections = []
    const host = {
      heads:async () => ({base,branch:'planning-'+writes,mode:'planning'}),
      inputs:async () => planningInputs(current),
      build:async seen => {
        const observed = current
        assert.deepEqual(seen.inputs,planningInputs(observed))
        const published = {
          base,revision:observed.revision,taken:observed.taken,queue:'demo/v1',project:'demo',
          order:ids.map(String),priorities:{1:1,2:1,3:1,4:1},donations:scopes,claims:[],dependencies:{},holds:[],conflicts:[]
        }
        const { batch,off } = await projectPass(root,published,scopes,reviewFacts(observed))
        assert.equal(off.size,0)
        const plan = planTeam(batch,[],1)
        assert.equal(plan.problem,undefined)
        selections.push(plan.choices.map(choice => choice.number))
        if (++builds === 1) current = latest
        return pageStamp(observed.revision,{'sources.json':JSON.stringify(observed),'queue.json':JSON.stringify(published)})
      },
      exclusive:fn => fn(),deskGaps:() => [],readback:async () => there,
      publish:async page => { there=page; writes++; return 'sent' },
      acknowledge:async () => { acknowledgements++ }
    }
    const stale = await publishPlanning(await observePlanning(host),host)
    assert.equal(stale.status,'withheld')
    assert.ok(stale.reasons.includes('pull #7'))
    assert.deepEqual([writes,acknowledgements,there],[0,0,null])
    const retry = await publishPlanning(await observePlanning(host),host)
    assert.equal(retry.status,'published')
    assert.deepEqual([writes,acknowledgements,there.revision],[1,1,'day.2'])
    assert.deepEqual(selections,[ids,moved ? [1,3,4] : ids])
  }
})
