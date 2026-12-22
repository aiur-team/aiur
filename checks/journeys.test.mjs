import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../docs/research/2026-12-15-aiur-v1-component-review/implementation/', import.meta.url)
const read = file => readFileSync(new URL(file,root),'utf8')
const routes = JSON.parse(read('launch/journeys.json'))
const [full, partial, simple] = routes
const product = JSON.parse(read('integration/groups.json')).map(g=>g.name.toLowerCase())
const ports = JSON.parse(read('integration/interfaces.json'))
const published = ports.flatMap(x=>[x,...x.more ?? []])
const commands = new Map(published.flatMap(p =>
  p.cli ? [[p.cli,p.effect]] : p.entry==='aiur --help' ? [[p.entry,p.effect]] : []))
const groups = route => route.steps.flatMap(s=>s.tools.map(t=>t[0]))

test('the full route omits only unused developer interfaces and permits repeated handoffs between steps', () => {
  assert.deepEqual([...new Set(groups(full))].sort(),product.filter(slug=>!['mcp','sdk'].includes(slug)).sort())
  for (const {steps} of routes) for (const {id,tools} of steps) {
    assert.equal(new Set(tools.map(t=>t[0])).size,tools.length,id)
  }
  const design=full.steps[5]
  assert.equal(design.id,'design')
  assert.deepEqual(design.messages.map(m=>m[2]).filter(v=>v.startsWith('Approve')),['Approve mock B','Approve prototype A'])
  const [mock,prototype]=design.artifacts
  assert.equal(prototype.from,mock.approved)
  for (const item of design.artifacts) {
    assert.deepEqual(item.rows.map(row=>row[0]),['A','B'])
    assert(design.messages.some(m=>m[2]==='Approve '+item.kind+' '+item.approved))
  }
  assert.deepEqual(design.estimates,{mock:25,prototype:65,implementation:100})
  for(const id of ['design','progress']) {
    assert(full.steps.find(s=>s.id===id).tools.some(([key])=>key==='request'))
  }
  assert(full.steps.some(s=>s.tools.some(t=>t[2])))
  assert.deepEqual(routes.map(r=>r.id),['full','partial','simple'])
  assert(groups(partial).length < groups(full).length && groups(partial).length > groups(simple).length)
  assert(!groups(simple).some(slug=>['runner','merge','release','review','executor'].includes(slug)))
  assert(!groups(partial).includes('setup'))
  const [setup,intake,plan] = full.steps
  assert.equal(full.steps.find(s=>s.id==='launch').title,'Start the workers')
  assert.doesNotMatch(full.steps.map(s=>s.title+' '+s.result).join(' '),/logins?|accounts?|two workers|two machines/i)
  assert.equal(setup.messages[0][2], 'Set up Aiur with the default settings.')
  assert.match(setup.tools.find(([slug])=>slug==='setup')[1], /\/aiur-init/)
  assert.doesNotMatch(JSON.stringify(setup), /PRs|assign|tickets(?!\.)|executor|combat|game|ship|flight|controls/i)
  assert.doesNotMatch(JSON.stringify(setup.details), /\/aiur-init/)
  assert.equal(intake.messages[0][2], full.prompt)
  assert.doesNotMatch(JSON.stringify(intake),/solo duel|multiplayer|brief|lead/i)
  assert.equal(intake.participants[1], 'Executor')
  assert(!intake.commands.length)
  assert(intake.messages.some(line=>line[2].includes('playing it feel')))
  assert.match(intake.tools.find(([slug])=>slug==='executor')[1], /\/aiur-executor/)
  assert.match(plan.tools.find(([slug])=>slug==='research')[1], /\/aiur-research-spike/)
  assert.doesNotMatch(JSON.stringify(plan), /open PRs|overlap|both suites|steering/i)
  assert.match(JSON.stringify(full.steps[4]), /Before pickup.*open pull requests/)
  assert.equal(plan.artifacts[0].kind, 'tickets')
  assert.deepEqual(plan.artifacts[0].columns, ['Ticket','Role','Complexity','Limit'])
  for (const [,role,size,limit] of plan.artifacts[0].rows) {
    assert.match(role, /^role:[a-z-]+$/)
    assert.match(size, /^complexity:[1-5]$/)
    assert.match(limit,/min/)
    assert(read('launch/DELEGATION.md').includes(role), role)
  }
  assert.doesNotMatch(JSON.stringify(routes), /Claude|Codex|Fable|Opus/i)
  const handbook=read('launch/OVERVIEW.md')
  for(const r of routes) assert(handbook.includes(r.prompt),r.id)
})

test('messages, references, recovery paths and command spellings resolve against current sources', () => {
  const order=JSON.parse(read('guides/40-52.json')).find(t=>t.id==='BO-45')
  assert(order.example[0].includes('aiur order show --stdin --json'))
  for (const route of routes) {
    const names = new Set()
    for (const s of route.steps) {
      assert(!names.has(s.id) && s.participants.length===3,s.id)
      names.add(s.id)
      assert(s.recovery.length===2 && s.recovery.every(Boolean) && s.details.length>0,s.id)
      for(const [from,to,line] of s.messages) {
        assert(s.participants[from] && s.participants[to] && from!==to && line,s.id)
      }
      const [file,section]=s.source.split('#')
      const matches=read(file).split('\n').filter(l=>l.startsWith('## ')).map(l=>l.slice(3).toLowerCase().replaceAll(' ','-'))
      assert(matches.includes(section),s.source)
      for (const cmd of s.commands) {
        const key=cmd.replace(/ --stdin --json$/,'')
        assert(commands.has(key),cmd)
        if (route===simple) assert.equal(commands.get(key),'read',cmd)
      }
      for (const [slug,caption] of s.tools) {
        assert(product.includes(slug), slug)
        assert(typeof caption === 'string' && caption.trim(), `${route.id}/${s.id}/${slug} needs a caption`)
      }
    }
  }
})

test('the walkthrough keeps the worker and reviewer lifetimes separate from approval', () => {
  const chapter=id=>full.steps.find(s=>s.id===id)
  const step=chapter('model')
  assert.deepEqual(step.commands,['aiur accounts --json','aiur spend quote'])
  assert.doesNotMatch(JSON.stringify(step),/five.point|two.point|SDK|game editor|rank logins/i)
  const launch=chapter('launch')
  assert.match(launch.result,/to-do/)
  const byTool = new Map(launch.tools.map(([id,usage])=>[id,usage]))
  assert.match(byTool.get('github'), /share.*reads.*parallel/i)
  assert.match(byTool.get('workspaces'), /private checkouts/i)
  const dispatch = read('launch/DISPATCH.md').split('## Parallel starts')[1].split('## Gateway snapshot')[0]
  assert.match(dispatch, /same effective visibility.*account.*repository.*query/)
  assert.match(dispatch, /live read for that decision.*cannot join a background refresh/)
  assert.match(read('components/BO-02.md'), /two identical concurrent refreshes share one call/i)
  assert.deepEqual(launch.artifacts.map(x=>x.kind),['capacity','brief','fleet'])
  const [capacity,brief,fleet]=launch.artifacts
  assert.match(JSON.stringify(brief),/Factory.*Project.*role:controls.*gm-input.*On demand/)
  assert(capacity.columns.includes('Free builds') && capacity.columns.includes('Free sessions'))
  assert.equal(new Set(fleet.rows.map(r=>r[3])).size, fleet.rows.length)
  for (const [ticket,,gateway] of fleet.rows) {
    assert(chapter('plan').artifacts[0].rows.some(row=>row[0]===ticket))
    assert(capacity.rows.some(row=>row[0]===gateway))
  }
  assert.equal(chapter('handoff').estimates.independent,60)
  const [channels,attention]=chapter('handoff').artifacts
  assert.deepEqual(channels.rows.map(r=>r[0]),['Native chat','Runner','Khala'])
  assert.deepEqual(attention.rows.map(r=>r[1]),['Immediate','Queued','Off'])
  assert.match(JSON.stringify(chapter('progress')), /progress_interval_seconds/)
  assert.match(read('launch/PROGRESS.md'), /progress_interval_seconds: 300/)
  assert.deepEqual(chapter('review').artifacts[0].rows.map(r=>r[0]),['H1','H2','H3'])
  const [,partial,final] = chapter('review').artifacts[0].rows
  assert.match(partial[2], /Idle/)
  assert.match(final[2], /Reviews .+ once/)
  assert.match(JSON.stringify(chapter('review')), /human owner approves/)
  assert.match(JSON.stringify(chapter('handoff')), /Workflow alone/)
  for (const cmd of chapter('handoff').commands) {
    assert(['read','preview'].includes(commands.get(cmd)), 'Observe the automatic handoff without changing ticket state')
  }
  assert.match(JSON.stringify(chapter('review')), /owner grant.+current revision/)
  assert.match(read('launch/REVIEW-CYCLE.md'), /superseded draft[\s\S]+disposition against H2/)
  assert.match(JSON.stringify(chapter('improve')), /without approval/)
})

test('the operator and reporting tracks share one authorized build view', () => {
  const step=full.steps.find(s=>s.id==='progress')
  assert.deepEqual(step.participants,['Creator','Dashboard','Factory'])
  const tools=new Map(step.tools.map(([name,caption,optional])=>[name,{caption,optional}]))
  for (const name of ['dashboard','chat','request','usage','fleet','runner','history']) assert.equal(tools.get(name)?.optional,false,name)
  for (const name of ['devices','api','alerts']) assert.equal(tools.get(name)?.optional,true,name)
  assert.match(tools.get('api').caption,/dashboard/)
  assert.match(tools.get('alerts').caption,/provider incident/)
  assert.doesNotMatch(JSON.stringify(step), /five.minute|every 5|300|playable|game editor|compare .*prototype/i)
})
