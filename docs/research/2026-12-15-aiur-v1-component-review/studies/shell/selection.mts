// Disposable workload probes only. No Aiur imports or access to the user's tmux socket.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home=mkdtempSync(join(tmpdir(),'aiur-lang-'))
const env={PATH:process.env.PATH,HOME:home,LC_ALL:'C',SHELL:'/bin/sh',TERM:'xterm'}
const socket=join(home,'private')
const tmux=['tmux','-f','/dev/null','-S',socket]
const project=join(home,'-project [two words]')
const fields='#{pid}|#{session_id}|#{pane_id}|#{pane_dead}|#{session_path}'
const inspect=[...tmux,'list-panes','-t','=fixture:','-F',fields]
const spawn=(cmd:string[],status=0)=>{
  const c=spawnSync(cmd[0],cmd.slice(1),{cwd:home,env,timeout:5000,encoding:'utf8'})
  if(c.error)throw c.error
  assert.equal(c.status,status,cmd[0]+' '+c.stderr)
  return c.stdout
}

function session(){
  mkdirSync(project)
  const create=[...tmux,'new-session','-d','-s','fixture','-c',project,'/bin/sh']
  // Start a separate sentinel so both clients use the same server, without a boot race.
  spawn([...tmux,'new-session','-d','-s','sentinel','/bin/sh'])
  const statuses=spawn(['bash','-c',[
    '"$@" & a=$!','"$@" & b=$!','wait "$a"; echo $?','wait "$b"; echo $?'
  ].join('\n'),'race',...create]).trim().split('\n').sort()
  assert.deepEqual(statuses,['0','1'])
  const row=spawn(inspect)
  assert.match(row,/^\d+\|\$\d+\|%\d+\|0\|/)
  assert.equal(row.split('|')[4],project+'\n')
  const pane=row.split('|')[2]
  spawn([...tmux,'send-keys','-t',pane,'cd /','Enter'])
  for(let i=0;i<50;i++){
    const path=spawn([...tmux,'display-message','-p','-t',pane,'#{pane_current_path}'])
    if(path==='/\n')break
    assert(i<49)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10)
  }
  assert.equal(spawn(inspect),row)
  const prefix=inspect.map(s=>s==='=fixture:'?'=fix:':s)
  const short=spawnSync('tmux',prefix.slice(1).map(s=>s==='=fix:'?'=fix':s),{env,timeout:5000,encoding:'utf8'})
  const barePrefixMatched=short.status===0 && short.stdout===row
  spawn(prefix,1)
  const fallback=spawn([...tmux,'display-message','-p','-t','=missing:',fields])
  assert.notEqual(fallback,row)
  return {row,prefix,barePrefixMatched,missingDisplay:fallback.replace(/^\d+/, 'PID').trimEnd()}
}

const bash=[
  'want=$1; shift',
  'if [[ $1 == tmux ]]; then',
  '  observed=$("$@") || exit 1',
  '  [[ $observed == "$want" ]]',
  'else',
  '  while IFS= read -r line; do [[ $line != "$want" ]] || exit 0; done < "$1"',
  '  exit 1',
  'fi'
].join('\n')
const rust=[
  'use std::{env,fs,process::{Command,exit}};',
  'fn main() { let args: Vec<_>=env::args().skip(1).collect();',
  'let ok=if args[1]=="tmux" {let c=Command::new(&args[1]).args(&args[2..]).output().unwrap();',
  'c.status.success() && c.stdout==format!("{}\\n",args[0]).as_bytes()}',
  'else {fs::read_to_string(&args[1]).unwrap().lines().any(|s| s==args[0])};',
  'exit(if ok {0} else {1}) }'
].join('\n')
function evaluate([want,...args]:string[]){
  if(args[0]!=='tmux')return readFileSync(args[0],'utf8').split('\n').includes(want)
  const c=spawnSync(args[0],args.slice(1),{encoding:'utf8',timeout:5000,env})
  if(c.error)throw c.error
  return c.status===0 && c.stdout===want+'\n'
}
function prepare(){
  const file=(name:string,body:string)=>{
    const path=join(home,name)
    writeFileSync(path,body+'\n')
    return path
  }
  const binary=join(home,'fixture')
  spawn(['rustc','-O',file('fixture.rs',rust),'-o',binary])
  const js=file('fixture.mjs',[
    "import {spawnSync} from 'node:child_process'",
    "import {readFileSync} from 'node:fs'",
    'const env=process.env', evaluate.toString(), 'process.exitCode=evaluate(process.argv.slice(2)) ? 0 : 1'
  ].join('\n'))
  const shell=['bash','--norc','--noprofile']
  return {
    bash:[...shell,file('fixture.bash',bash)], rust:[binary], node:[process.execPath,js], resident:[],
    grep:[...shell,file('grep.bash','exec grep -F -x -q -- "$1" "$2"')]
  }
}

type Arms=ReturnType<typeof prepare>
function exercise(arms:Arms,args:string[],negatives:string[][]){
  const keys=(Object.keys(arms) as (keyof Arms)[]).filter(k=>k!=='grep'||args[1]!=='tmux')
  function verify(k:keyof Arms,input:string[],match:boolean){
    if(k==='resident')assert.equal(evaluate(input),match)
    else spawn([...arms[k],...input],match?0:1)
  }
  for(const k of keys){
    for(const bad of negatives)verify(k,bad,false)
    for(let j=0;j<3;j++)verify(k,args,true)
  }
  const blocks=[]
  for(let i=0;i<40;i++){
    const offset=i%keys.length, order=[...keys.slice(offset),...keys.slice(0,offset)]
    if(Math.floor(i/keys.length)%2)order.reverse()
    const ns:number[]=[]
    for(const k of order){
      const start=process.hrtime.bigint()
      verify(k,args,true)
      const elapsed=Number(process.hrtime.bigint()-start)
      assert(elapsed>0 && elapsed<5e9)
      ns[keys.indexOf(k)]=elapsed
    }
    blocks.push({order:order.join(','),ns})
  }
  return {keys,blocks}
}
function run(){
  const arms=prepare()
  const {row,prefix,barePrefixMatched,missingDisplay}=session()
  const want=row.slice(0,-1)
  const pane=exercise(arms,[want,...inspect],[[want,...prefix],[want+'-other',...inspect]])
  assert.equal(spawn(inspect),row)
  const guides=(n:number)=>{
    const file=join(home,'guide list')
    const key='-last [literal].* entry'
    writeFileSync(file,[...Array.from({length:n-1},(_,i)=>'guide-'+i),key,''].join('\n'))
    return exercise(arms,[key,file],[['guide-.*',file]])
  }
  const tools=['tmux','bash','rustc','grep'].map(k=>spawn([k,k==='tmux'?'-V':'--version']).split('\n')[0])
  const metadata={tools,node:process.version,os:process.platform,arch:process.arch,barePrefixMatched,missingDisplay}
  const results={pane,small:guides(78),large:guides(8192)}
  const body=JSON.stringify({metadata,...results}).replaceAll('{"order":','\n{"order":')
  console.log(body)
}
try { run() } finally {
  spawnSync('tmux',['-S',socket,'kill-server'],{env,timeout:5000})
  rmSync(home,{recursive:true,force:true})
}
