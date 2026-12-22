import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const workflow = readFileSync('.github/workflows/v1.yml','utf8')
const beforeCheckout = workflow.split('      - uses: actions/checkout@')[0]
const shell = beforeCheckout.split('        run: |\n')[1]?.replace(/^          /gm,'')

test('outside runs stop before checkout until the project owner authorizes the exact workflow rerun', t => {
  assert.match(beforeCheckout, /if: github.event_name == 'pull_request'/)
  assert.doesNotMatch(workflow, /pull_request_target|workflow_run:|: write|self-hosted/)
  assert.match(workflow,/persist-credentials: false/)
  assert.ok(shell)
  const dir = mkdtempSync(join(tmpdir(),'aiur-review-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path = join(dir,'event.json')
  const gh = join(dir,'gh')
  writeFileSync(gh, '#!/usr/bin/env bash\n[[ "$*" == "api --hostname github.com users/requester --jq .id" ]] || exit 9\necho "$CALLER"\n')
  chmodSync(gh,0o700)
  const run = (author, origin=1241902373, ref='feature', attempt=1, actor='') => {
    writeFileSync(path,JSON.stringify({repository:{id:1241902373},pull_request:{
      user:{id:author,type:'User'},head:{repo:{id:origin},ref}
    }}))
    const {status,error} = spawnSync('bash',['-c',shell],{cwd:dir,env:{
      PATH:dir+':'+process.env.PATH, GITHUB_EVENT_PATH:path, GITHUB_RUN_ATTEMPT:String(attempt),
      GITHUB_REPOSITORY:'aiur-team/aiur', GITHUB_TRIGGERING_ACTOR:'requester', CALLER:String(actor)
    },timeout:5000})
    assert.ifError(error)
    return status
  }
  assert.equal(run(1020682),0)
  assert.equal(run(257914776),0)
  assert.equal(run(1020682,1241902373,'donate/123'),1)
  assert.equal(run(1020682,81),1)
  assert.equal(run(undefined),1)
  assert.equal(run(90),1)
  assert.equal(run(90,81,'feature',1,1020682),1)
  assert.equal(run(90,81,'feature',2,257914776),1)
  assert.equal(run(90,81,'feature',2,1020682),0)
})
