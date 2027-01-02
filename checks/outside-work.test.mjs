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
  assert.match(beforeCheckout, /^ +if: github\.event_name == 'pull_request'$/m)
  assert.doesNotMatch(workflow, /pull_request_target|workflow_run:|: write|self-hosted/)
  assert.match(workflow,/persist-credentials: false/)
  assert.ok(shell)
  const dir = mkdtempSync(join(tmpdir(),'aiur-review-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path = join(dir,'event.json')
  const gh = join(dir,'gh')
  writeFileSync(gh, '#!/usr/bin/env bash\n[[ "$*" == "api --hostname github.com users/requester --jq .id" ]] || exit 9\necho "$CALLER"\n')
  chmodSync(gh,0o700)
  const run = (author, origin=1241902373, ref='feature', attempt=1, actor='', job='verify') => {
    writeFileSync(path,JSON.stringify({repository:{id:1241902373},pull_request:{
      user:{id:author,type:'User'},head:{repo:{id:origin},ref}
    }}))
    const {status,error} = spawnSync('bash',['-c',shell],{cwd:dir,env:{
      PATH:dir+':'+process.env.PATH, GITHUB_EVENT_PATH:path, GITHUB_RUN_ATTEMPT:String(attempt),
      GITHUB_REPOSITORY:'aiur-team/aiur', GITHUB_TRIGGERING_ACTOR:'requester', CALLER:String(actor), GITHUB_JOB:job, GROUP:job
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
  for (const job of ['select','part_a','part_b','part_c','verify']) assert.equal(run(90,81,'feature',1,'',job),1,job)
})

test('every job holds outside work first, because all of them have the same steps and the same limit', () => {
  const [, ...parts] = workflow.split('\njobs:\n')[1].split(/^  (\w+):\n/m), jobs = {}
  for (let i = 0; i < parts.length; i += 2) jobs[parts[i]] = parts[i + 1]
  assert.deepEqual(Object.keys(jobs), ['select','part_a','part_b','part_c','verify'])
  for (const [name, job] of Object.entries(jobs)) {
    assert.match(job, /^    runs-on: ubuntu-24\.04\n    timeout-minutes: 8\n    env:\n      GROUP: (\w+)\n/m)
    assert.equal(/GROUP: (\w+)/.exec(job)[1], name)
    assert.doesNotMatch(job, /^    (?:permissions|container|uses|secrets|continue-on-error|strategy|services):/m)
    assert.equal(job.match(/^    steps:.*$/gm).join(), name === 'select' ? '    steps: &steps' : '    steps: *steps')
  }
  // All five jobs take this step from the first one. A narrower condition would let some of them check out held work.
  assert.match(jobs.select, /    steps: &steps\n(?: +#.*\n)+      - name: Hold outside work[^\n]*\n        if: github\.event_name == 'pull_request'\n        env:\n/)
  assert.equal(jobs.select.match(/^ +(?:- )?if:/gm).length, 1)
  for (const name of ['part_a','part_b','part_c']) assert.match(jobs[name], /^    needs: select\n    if: needs\.select\.outputs\.full == 'true'$/m)
  // Without this condition GitHub skips the last job after a failure, and a skipped check can count as passed.
  assert.match(jobs.verify, /^    name: V1 verification\n    needs: \[select, part_a, part_b, part_c\]\n    if: always\(\)$/m)
  assert.doesNotMatch(jobs.select.split('    steps: &steps')[1], /continue-on-error|always\(\)/)
  assert.match(jobs.select, /JOBS: \$\{\{ toJSON\(needs\) \}\}\n/)
  assert.match(jobs.select, /AIUR_CI_JOBS="\$JOBS" AIUR_CI_RUN="\$GITHUB_RUN_ID\/\$GITHUB_RUN_ATTEMPT" AIUR_CI_RECEIPT="\$RUNNER_TEMP\/receipt" \\\n +AIUR_PREPARE_WIRE=1 node scripts\/ci\/run\.mts --group "\$GROUP" --base "\$base"\n/)
  // Each job has only this permission. None of them can change anything.
  assert.equal(workflow.match(/^ *permissions:\n(?: +.*\n)+/gm).join(), 'permissions:\n  contents: read\n')
  // The result of a job is the last thing that it does.
  assert.match(jobs.select, /Verify tests left a clean checkout[^]*        id: proof\n        shell: bash\n        run: cat "\$RUNNER_TEMP\/receipt" >> "\$GITHUB_OUTPUT"\n\s*$/)
})
