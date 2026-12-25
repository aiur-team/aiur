import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { root, offers } from './plan.mjs'

test('one donor, one branch and one reviewable commit, with no service writes', t => {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'aiur-donor-'))
  t.after(() => rmSync(home, {recursive:true, force:true}))
  const cwd = join(home, 'copy')
  const write = (name, text) => {
    mkdirSync(dirname(name), {recursive:true})
    writeFileSync(name, text)
  }
  const plan = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
  const [task] = offers()
  const issue = String(task.issue)
  const reading = {observedAt:new Date().toISOString(), paidFallback:false,
    reset:new Date(Date.now()+36*3600000).toISOString(), remainingPercent:75,donatedPercent:0,otherWindows:[]}
  let input = JSON.stringify(reading)
  for (const f of [...['project.json','donate.mjs','models.mjs','plan.mjs','session.mjs','preview.mjs','notice.mjs','allowance.mjs','feedback.mjs'].map(s=>'components/donate/'+s),
    ...['graph.json','tracker.json','tools/allowed-paths.mjs','launch/order.json','launch/donate-scopes.json'].map(s=>plan+s)]) {
    mkdirSync(dirname(join(cwd,f)), {recursive:true})
    copyFileSync(join(root,f),join(cwd,f))
  }
  const id = 'aaaa0000-0000-0000-0000-000000000000'
  const env = { PATH:process.env.PATH, HOME:home, GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:'/dev/null',
    CLAUDE_CODE_SESSION_ID:id, TITLE:task.title, ISSUE:issue }
  const git = (...args) => execFileSync('git',args,{cwd,env,encoding:'utf8',stdio:'pipe'}).trim()
  git('init','-b','v1')
  git('config','user.name','Fixture')
  git('config','user.email','fixture@example.org')
  git('add','.')
  git('commit','-m','base')
  env.BASE = git('rev-parse','HEAD')
  const mock = join(import.meta.dirname,'test-services.mjs')
  const run = (ok, ...args) => {
    const result = spawnSync(process.execPath,['--import',mock,'components/donate/donate.mjs',...args],
      {cwd,env,input,encoding:'utf8',timeout:10000})
    assert.equal(result.status,ok ? 0 : 1,result.stdout+result.stderr)
    assert.doesNotMatch(result.stdout+result.stderr,/PRIVATE|aaaa0000/)
    return result.stdout+result.stderr
  }
  const session = model => write(join(home,'.claude/projects/test',id+'.jsonl'),JSON.stringify({
    type:'assistant',sessionId:id,message:{model,content:'PRIVATE'},timestamp:new Date().toISOString()
  })+'\n')
  env.SIGNED_OUT='yes'
  assert.match(run(false,'next'),/GitHub login/)
  delete env.SIGNED_OUT
  assert.match(run(true,'next'), /No assignment needed/)
  assert.match(run(true,'preview'), /"availablePercent": 30/)
  assert.match(run(true,'reminder'), /BEGIN:VALARM/)
  input = '{"PRIVATE"'
  run(false,'preview')
  input = JSON.stringify(reading)
  session('claude-opus-6-1')
  assert.match(run(false,'model'), /requires claude-opus-6-2/)
  session('claude-opus-6-2')
  assert.match(run(true,'model'),/No task authorized/)
  env.METHOD='api_key'
  assert.match(run(false,'check',issue), /subscription/)
  delete env.METHOD
  assert.match(run(true,'check',issue), /setup preferences/)
  git('switch','-c','donate/'+issue)
  const start = ['start',issue,'--spare-only','--announce']
  run(false,'start',issue,'--announce')
  input = JSON.stringify({...reading,remainingPercent:40})
  assert.match(run(false,...start), /No spare/)
  input = JSON.stringify(reading)
  const comments = () => JSON.parse(readFileSync(join(home,'comments.json'),'utf8'))
  const started = run(true,...start)
  assert.match(started, /Posted a public start/)
  assert.doesNotMatch(started, /supervised|no automatic repeat/i)
  assert.equal(statSync(join(cwd,'.git/aiur-donate.json')).mode & 0o777,0o600)
  run(false,...start)
  assert.equal(comments().length,1)
  assert.doesNotMatch(comments()[0].body,/PRIVATE|aaaa0000|Percent|[Mm]odel/)
  env.HIDDEN='yes'
  run(true,'verify',issue)
  delete env.HIDDEN
  input = JSON.stringify({...reading,remainingPercent:45})
  assert.match(run(false,'verify',issue), /protected balance/)
  input = JSON.stringify(reading)
  env.OWNER='99'
  assert.match(run(false,'verify',issue), /assign/)
  delete env.OWNER
  write(join(cwd,'unrelated'),'PRIVATE')
  assert.match(run(false,'verify',issue), /Out-of-scope/)
  rmSync(join(cwd,'unrelated'))
  for (const f of task.files) write(join(cwd,f),'// temporary test fixture\n')
  run(true,'verify',issue)
  run(false,'ready',issue)
  git('add','--',...task.files)
  git('commit','-m','fixture')
  const draft = run(true,'ready',issue)
  assert.match(draft, /Check the setup authorization/)
  assert.doesNotMatch(draft, /donor review|ask before/i)
  assert.match(run(true,'ready',issue), /Agents review only/)
  assert.equal(comments().length,1)
  env.PUBLISHED = git('rev-parse','HEAD')
  run(true,'stop')
  assert.match(run(false,'check',issue),/overlapping/)
  assert.equal(JSON.parse(run(true,'review',issue,'701')).state,'CHANGES_REQUESTED')
  assert.match(run(false,'revise',issue,'701'),/spare usage/)
  env.COMPETING = 'yes'
  assert.match(run(false,'revise',issue,'701','--spare-only'),/overlapping/)
  delete env.COMPETING
  run(true,'revise',issue,'701','--spare-only')
  run(true,'verify',issue)
  env.REVIEW_STATE = 'APPROVED'
  assert.match(run(false,'verify',issue),/Already approved/)
  delete env.REVIEW_STATE
  write(join(cwd,task.files[0]),'// response to review\n')
  git('add','--',task.files[0])
  git('commit','-m','response')
  const revision = run(true,'ready',issue)
  assert.match(revision, /same fork PR #701/)
  assert.doesNotMatch(revision, /ask before/i)
  assert.equal(comments().length,1)
  git('commit','--allow-empty','-m','extra history')
  assert.match(run(false,'ready',issue), /exactly one commit/)
  run(true,'stop')
  delete env.PUBLISHED
  assert.match(run(false,'verify',issue), /No local permission/)
  git('switch','-C','donate/'+issue,env.BASE)
  assert.match(run(true,...start), /Recent start/)
  assert.equal(comments().length,1)
  run(true,'stop')
  write(join(home,'comments.json'),'[]')
  env.LOST='yes'
  assert.match(run(true,...start), /unconfirmed/)
  delete env.LOST
  run(true,'verify',issue)
  assert.match(run(false,...start), /existing permission/)
  assert.equal(comments().length,1)
  run(true,'stop')
  write(join(home,'comments.json'),'[]')
  assert.match(run(true,'start',issue,'--spare-only'),/No public note/)
  assert.deepEqual(comments(),[])
  run(true,'stop')

  // A single guide is the whole assignment. Prove the CLI won't allow an extra file.
  const guide=offers().find(t=>!t.needs.length && t.files[0].endsWith('/SKILL.md'))
  env.ISSUE=String(guide.issue)
  env.TITLE=guide.title
  git('switch','-c','donate/'+env.ISSUE,env.BASE)
  run(true,'start',env.ISSUE,'--spare-only')
  const [file]=guide.files
  write(join(cwd,file),'Fixture only')
  write(join(cwd,file+'.test.ts'),'unapproved')
  assert.match(run(false,'verify',env.ISSUE), /Out-of-scope/)
  rmSync(join(cwd,file+'.test.ts'))
  run(true,'verify',env.ISSUE)
  git('add','--',file)
  git('commit','-m','single file')
  assert.match(run(true,'ready',env.ISSUE), /Draft only/)
  run(true,'stop')
})

test('setup can authorize recurring work, draft PRs and scoped revisions without repeated prompts', () => {
  const guide = readFileSync(new URL('SKILL.md', import.meta.url), 'utf8')
  assert.match(guide, /Authorize at setup/)
  assert.match(guide, /draft pull requests and in-scope revisions/)
  assert.match(guide, /revoked/)
  assert.match(guide, /new branch, day or tier never refills/i)
  assert.doesNotMatch(guide, /fresh consent|separate publication consent|ask separately|ask (?:the donor )?before (?:starting|a revision|publishing)/i)
})

test('standing permission also applies to the linked contribution and trust guides', () => {
  const directory = new URL('../../docs/research/2026-12-17-volunteer-agents/', import.meta.url)
  const requests = /every return still requires|donor approves the exact .*diff|ask (?:me |the donor )?(?:again |before )(?:starting work|sharing|publishing)|reconfirm each (?:draft|PR)/i
  for (const file of ['GUIDE.md','TRUST.md','REVIEW.md','README.md','PROVIDERS.md','PLAN.md']) {
    const source = readFileSync(new URL(file,directory),'utf8')
    assert.equal(source.match(requests)?.[0] ?? '', '', file)
  }
})
