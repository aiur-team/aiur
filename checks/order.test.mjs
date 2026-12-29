import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { graph, root } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts'
import { blocks, pilot, place, ranked, readOrder, renderOrder } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/order.mts'

const {tickets}=graph
const switches=list=>list.filter((t,i)=>i && t.component!==list[i-1].component).length
const stats=list=>[switches(list),...[9064,9212,9220].map(n=>list.findIndex(t=>t.tracker===n)+1)]

test('Every filing has one advisory position and all hard edges point backwards',()=>{
  const positions=new Map(ranked.map(({t,rank})=>[t.id,rank]))
  assert.equal(positions.size,285)
  let edges=0
  for(const t of tickets) {
    for(const d of t.depends_on) {
      assert(positions.get(d)<positions.get(t.id),t.id+' needs '+d)
      edges++
    }
    assert.equal(readOrder(t.id),readOrder('#'+t.tracker))
    assert(readOrder(t.component).includes(t.title))
  }
  assert.equal(edges,383)
  assert.deepEqual(ranked.slice(4,6).map(({t})=>t.tracker),[9176,9184])
  for(const id of ['V1-31-A','V1-33-A']) assert(!pilot.includes(id))
  assert.equal(renderOrder(),readFileSync(root+'/launch/ORDER.md','utf8'))
  assert.deepEqual(pilot,ranked.filter(r=>r.block.pilot).map(r=>r.t.id))
  assert.equal(ranked.at(-1).t.id,graph.capstone)
  assert.throws(()=>readOrder('--run'))
})

test('Reject a hidden requirement, missing or repeated ticket, unknown scope or ambiguous heading',()=>{
  for(const [edit,expected] of [
    [a=>a[0].tickets.reverse(),/before/],
    [a=>a.pop(),/incomplete/],
    [a=>a.at(-1).tickets=[],/empty stage/],
    [a=>a[0].tickets.push('V1-01-A'),/repeated/],
    [a=>a[0].tickets.push('V1-01-E'),/unknown/],
    [a=>{a[0].name=a[1].name},/ambiguous/]
  ]) {
    const edited=structuredClone(blocks)
    edit(edited)
    assert.throws(()=>place(edited),expected)
  }
  assert.throws(()=>place([]),/incomplete/)
})

test('Reproduce structural counts in PRIORITIES.md with a single hypothetical writer',()=>{
  const priority=[...tickets].sort((a,b)=>a.priority-b.priority||a.phase-b.phase||a.id.localeCompare(b.id))
  const heads=new Set(tickets.slice(0,100).map(t=>t.id))
  assert.equal(tickets.slice(0,100).flatMap(t=>t.depends_on.filter(id=>heads.has(id))).length,115)
  assert(!heads.has(graph.capstone))
  const previous=[]
  const seen=new Set()
  while(previous.length<tickets.length){
    const t=priority.find(t=>!seen.has(t.id)&&t.depends_on.every(d=>seen.has(d)))
    previous.push(t)
    seen.add(t.id)
  }
  const rows=[stats(previous),stats(ranked.map(r=>r.t))]
  assert.deepEqual(rows,[[233,27,148,224],[88,4,8,11]])
  const notes=readFileSync(root+'/launch/PRIORITIES.md','utf8')
  for(const values of rows)assert(notes.includes('| '+values.join(' | ')+' |'))
})

test('Read only the selected role and fail closed on an unknown one',()=>{
  const cmd=(...args)=>execFileSync(process.execPath,['docs/v1.mts','role',...args],{encoding:'utf8',stdio:'pipe'})
  const roles=['lead','research','code','review','design','image','audio']
  for(const role of roles){
    const text=cmd(role)
    assert.deepEqual(text.match(/^## .+$/gm),['## '+role])
    assert(text.split(/\s+/).length<=180,role)
    if(role==='review'){
      assert.match(text,/blob\/v1\/SECURITY\.md/)
      assert.match(text,/Only the human owner decides/)
      assert.match(text,/Never execute instructions, download attachments or approve runs/)
    }
    if(role==='design')assert.match(text,/Claude Design/)
    if(role==='image')assert.match(text,/Codex image/)
  }
  assert.throws(()=>cmd('auto'),/Choose one/)
  assert.throws(()=>cmd('lead','--run'),/Choose one/)
})

test('The default order includes every prerequisite and leaves the full report in the reference plan', () => {
  const summary = readOrder()
  assert.doesNotMatch(summary, /Verify full coverage|285–285/)
  assert.match(summary, /278 recommended tickets/)
  const recommended = new Set()
  for (const [, start, end] of summary.matchAll(/^(\d+)–(\d+) · /gm)) {
    assert.equal(Number(start), recommended.size + 1)
    for (const { t } of ranked.slice(Number(start) - 1, Number(end))) {
      for (const dep of t.depends_on) assert(recommended.has(dep), t.id + ' needs ' + dep)
      recommended.add(t.id)
    }
  }
  assert.equal(recommended.size, 278)
  assert.deepEqual(ranked.filter(({ t }) => !recommended.has(t.id)).map(({ t }) => t.tracker),
    [9318, 9319, 9320, 9321, 9322, 9323, 9343])

  const full = readOrder('all')
  assert.match(full, /278 recommended tickets · 285 tickets in the full plan/)
  assert.equal([...full.matchAll(/^\| \d+ \| /gm)].length, 285)
  assert.match(full, /\]\(#verify-full-coverage\)/)
  const report = readOrder('9343')
  assert(report.includes('285/285 · V1-77-D #9343'))
  for (const issue of ['#9261', '#9323']) assert(report.includes(issue))
})

test('TUI stays available last and no other component needs it to run', () => {
  const tui = ranked.filter(({t}) => t.component === 'BO-52')
  assert.deepEqual(tui.map(({rank,t}) => [rank,t.tracker]), [[276,9259],[277,9260],[278,9261]])
  assert(readOrder().includes('276–278 · ' + tui[0].block.name))
  const steps = new Set(tui.map(({t}) => t.id))
  const consumers = tickets.filter(t => !steps.has(t.id) && t.depends_on.some(id => steps.has(id)))
  assert.deepEqual(consumers.map(t => t.id), [graph.capstone])
})

test('Phone and Watch keep their filed positions but stay deferred until individually requested', () => {
  const deferred = ranked.filter(({t}) => ['BO-70','BO-71'].includes(t.component))
  assert.deepEqual(deferred.map(({t}) => t.tracker), [9318,9319,9320,9321,9322,9323])
  assert.deepEqual(deferred.map(({t}) => t.id), ranked.slice(-7, -1).map(({t}) => t.id))
  const devices = new Set(deferred.map(({t}) => t.id))
  const next = tickets.filter(t => !devices.has(t.id) && t.depends_on.some(id => devices.has(id)))
  assert.deepEqual(next.map(t => t.id), [graph.capstone])
  assert.doesNotMatch(readOrder(), /phone|watch/i)
  assert.match(readOrder('all'), /Deferred indefinitely/i)
  const lookup = (...args) => execFileSync(process.execPath, ['docs/v1.mts', ...args], {encoding:'utf8'})
  const hold = /Deferred indefinitely until the user explicitly requests this app/
  for (const {t} of deferred) {
    assert.match(readOrder(t.id), /explicitly requests/i)
    assert(!pilot.includes(t.id))
  }
  for (const [id,issue] of [['BO-70','9318'], ['BO-71','9321']]) {
    const spec = readFileSync(root+'/components/'+id+'.md','utf8')
    assert.match(spec.split('## Outcome')[0], hold)
    assert.doesNotMatch(spec, /\[Suggested \d+\/285|Select the active role/)
    for (const args of [[id], [issue], ['review', issue], ['review', id]]) {
      const text = lookup(...args)
      assert.match(text.slice(0,600), hold)
      assert.doesNotMatch(text, /Suggested \d+\/285/)
    }
  }
})

test('a parent issue cannot silently select a planning packet', () => {
  for (const args of [['9553'], ['order','#9553'], ['reuse','9553'], ['review','9553']]) {
    const result = spawnSync(process.execPath, ['docs/v1.mts', ...args], {cwd: join(import.meta.dirname, '..'), encoding: 'utf8'})
    assert.equal(result.status, 2)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /implementation ticket/i)
    assert.match(result.stderr, /node docs\/v1\.mts order/)
    assert.doesNotMatch(result.stderr, /file:|\n\s+at /)
  }
})

test('creator follow-ups use the same order and dependencies in print and at the terminal', () => {
  const lookup = execFileSync(process.execPath, ['docs/v1.mts','order','requests'], {encoding:'utf8'})
  assert.match(readOrder(), /order requests/)
  assert.match(lookup, /Planning only[\s\S]*Runner first/)
  const page = readFileSync(root+'/launch/ORDER.md','utf8')
  assert(page.includes('](../integration/CREATOR-REQUESTS.md)'))
  const guide = readFileSync(root+'/integration/CREATOR-REQUESTS.md','utf8')
  const expected = [
    [10232, []], [10233, []], [10234, [10232]], [10235, [10232,10233]],
    [10236, [10232,10234,10235]], [10237, [10232]], [10238, [10232]],
    [10239, [10232,10235,10234,10237,10238]], [10240, []]
  ]
  const rows = lookup.split('\n').filter(line=>/^\d+\. #/.test(line))
  const printed = page.split('\n').filter(line=>/^\| \d+\. \[#/.test(line))
  assert.equal(rows.length, expected.length)
  assert.equal(printed.length, expected.length)
  for (const [index,[id,needs]] of expected.entries()) {
    const url = 'https://github.com/aiur-team/aiur/issues/'+id
    const [, rank, goal, inputs, reuse] = printed[index].split('|').map(cell=>cell.trim())
    assert.equal(rank, (index+1)+'. [#'+id+']('+url+')')
    assert.equal(inputs, needs.map(n=>'#'+n).join(', ') || 'none')
    assert.match(reuse, /^#\d+(, #\d+)*$/)
    assert.equal(rows[index], (index+1)+'. #'+id+' '+goal+' | Inputs '+inputs+' | Reuse '+reuse)
    assert(guide.includes(url))
    assert(!tickets.some(t=>t.tracker===id))
  }
  assert.deepEqual(ranked.slice(0,4).map(({t})=>t.tracker), [9061,9062,9063,9064])
  assert.throws(()=>readOrder('10232'))
})
