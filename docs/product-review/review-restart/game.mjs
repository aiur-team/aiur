import { execFileSync, spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const root=process.env.LOCAL_REVIEW
assert(root && root.startsWith(tmpdir()+'/game-check-'))
export const paths=Object.fromEntries(['origin','writer','reviewer','integration','verify'].map(k=>[k,join(root,k)]))
export function git(cwd,...args) {
  return execFileSync('git',['-c','user.name=Local reviewer','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],
    {cwd,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{PATH:process.env.PATH,HOME:root,LANG:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_ALLOW_PROTOCOL:'file'}}).trim()
}

const reverse=process.env.JOIN_MODE==='reverse'
const makeGame=level=>'export function advance(position, frame, previous) {\n'+
  '  return '+((level===3||level===2&&!reverse)?'frame === previous ? position : ':'')+'position + 1\n}\n'+
  'export function blur(pressed) {\n  return '+((level===3||level===2&&reverse)?'false':'pressed')+'\n}\n'
export function saveChange(level) {
  const dir=paths.writer
  writeFileSync(join(dir,'ship.mjs'),makeGame(level))
  git(dir,'add','ship.mjs')
  git(dir,'commit','-qm','Local controls step '+level)
  git(dir,'push','-q','origin','HEAD:refs/heads/game-controls')
  return git(dir,'rev-parse','HEAD')
}
export function setup() {
  const {origin,writer}=paths
  git(root,'init','--bare','--initial-branch=main',origin)
  git(root,'clone','-q',origin,writer)
  writeFileSync(join(writer,'README.md'),'Offline controls example.\n')
  git(writer,'add','README.md')
  git(writer,'commit','-qm','Local base')
  git(writer,'push','-q','origin','main')
  const B=git(writer,'rev-parse','HEAD')
  git(writer,'switch','-qc','game-controls')
  return {B,H1:saveChange(1)}
}
export function head(branch='game-controls') {
  return git(paths.origin,'rev-parse','refs/heads/'+branch)
}
export function readTests(sha,repo=paths.reviewer) {
  const dir=mkdtempSync(repo+'-')
  git(root,'clone','-q',paths.origin,dir)
  git(dir,'checkout','-q','--detach',sha)
  assert.equal(git(dir,'rev-parse','HEAD'),sha)
  const outcomes={},failed=[]
  const tests={
    F1:'assert.equal(advance(4,7,7),4);assert.equal(advance(4,8,7),5)',
    F2:'assert.equal(blur(true),false);assert.equal(blur(false),false)'
  }
  for(const [id,expression] of Object.entries(tests)) {
    const source="import {advance,blur} from './ship.mjs';import assert from 'node:assert/strict';"+expression
    const p=spawnSync(process.execPath,['--input-type=module','-e',source],{cwd:dir,encoding:'utf8',env:{LANG:'C'},timeout:4000})
    if(p.status!==0){
      assert.equal(p.status,1);assert.match(p.stderr,/ERR_ASSERTION/);failed.push(id)
    }
    const digest=createHash('sha256').update(JSON.stringify([sha,source,p.status])).digest('hex')
    outcomes[id]={status:p.status,digest}
  }
  assert.equal(git(dir,'status','--porcelain'),'')
  return {head:sha,tree:git(dir,'rev-parse','HEAD^{tree}'),outcomes,failed}
}

export function loseReply() {
  // An independent local process creates and pushes the second repair, then exits without a report.
  const child=spawnSync(process.execPath,[import.meta.filename,'commit'],{cwd:root,encoding:'utf8',
    env:{LOCAL_REVIEW:root,PATH:process.env.PATH,TMPDIR:tmpdir()},timeout:10000})
  assert.equal(child.status,82,child.stderr)
  assert.equal(child.stdout,'')
}
if(process.argv[2]==='commit') {
  saveChange(3)
  process.exit(82)
}