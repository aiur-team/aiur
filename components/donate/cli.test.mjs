import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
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
  for (const f of [...['project.json','donate.mjs','models.mjs','plan.mjs','session.mjs'].map(s=>'components/donate/'+s),
    ...['graph.json','tracker.json','launch/order.json'].map(s=>plan+s)]) {
    mkdirSync(dirname(join(cwd,f)), {recursive:true})
    copyFileSync(join(root,f),join(cwd,f))
  }
  const id = 'aaaa0000-0000-0000-0000-000000000000'
  const env = { PATH:process.env.PATH, HOME:home, GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:'/dev/null',
    CLAUDE_CODE_SESSION_ID:id, TITLE:task.title }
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
      {cwd,env,encoding:'utf8',timeout:10000})
    assert.equal(result.status,ok ? 0 : 1,result.stdout+result.stderr)
    assert.doesNotMatch(result.stdout+result.stderr,/PRIVATE|aaaa0000/)
    return result.stdout+result.stderr
  }
  const session = model => write(join(home,'.claude/projects/test',id+'.jsonl'),JSON.stringify({
    type:'assistant',sessionId:id,message:{model,content:'PRIVATE'},timestamp:new Date().toISOString()
  })+'\n')
  const reset = new Date(Date.now()+3600000).toISOString().replace(/\.\d+Z$/,'Z')
  session('claude-opus-6-1')
  assert.match(run(false,'model'), /requires claude-opus-6-2/)
  session('claude-opus-6-2')
  assert.match(run(true,'model'),/No task authorized/)
  env.METHOD='api_key'
  assert.match(run(false,'check','9061'), /subscription/)
  delete env.METHOD
  run(true,'check','9061')
  git('switch','-c','donate/9061')
  run(false,'start','9061',reset)
  run(true,'start','9061',reset,'--spare-only')
  assert.equal(statSync(join(cwd,'.git/aiur-donate.json')).mode & 0o777,0o600)
  run(false,'start','9061',reset,'--spare-only')
  env.OWNER='99'
  assert.match(run(false,'verify','9061'), /assign/)
  delete env.OWNER
  write(join(cwd,'unrelated'),'PRIVATE')
  assert.match(run(false,'verify','9061'), /Out-of-scope/)
  rmSync(join(cwd,'unrelated'))
  for (const f of task.files) write(join(cwd,f),'// temporary test fixture\n')
  run(true,'verify','9061')
  run(false,'ready','9061')
  git('add','--',...task.files)
  git('commit','-m','fixture')
  assert.match(run(true,'ready','9061'), /Ready for donor review/)
  git('commit','--allow-empty','-m','extra history')
  assert.match(run(false,'ready','9061'), /exactly one commit/)
  run(true,'stop')
  assert.match(run(false,'verify','9061'), /No local permission/)
})
