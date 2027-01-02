// Simulated GitHub, provider and clock. Git, the command lines, files and the lead's desk stay real.
import cp, { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs, { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import { createDesk, openDesk } from '../work-claims/examples/desk.mts'
const {env} = process
const self = import.meta.filename
// Early Node 24 prints exactly this on stderr. Leave it out once. Anything else stays and fails an exact comparison.
const warning = /^\(node:\d+\) ExperimentalWarning: SQLite is an experimental feature and might change at any time\n\(Use `node --trace-warnings \.\.\.` to show where the warning was created\)\n/m
export const heard = err => err.replace(warning,'')
/** A failed reading shows both outputs. */
export const parsed = (out,text) => { try { return JSON.parse(out) } catch { assert.fail('Not JSON: '+text) } }
export const answer = (code,out,err='') => ({ok:code===0,text:err+out,said:heard(err)+out,value:code===0 ? parsed(out,err+out) : undefined})
let reads = 0, looks = 0, heads = 0, bases = 0
const json = (file,otherwise) => existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : otherwise

function install() {
  const shift = Number(env.SHIFT ?? 0), now = Date.now
  Date.now = () => now()+shift
  globalThis.fetch = async url => {
    if (!url.startsWith('https://platform.claude.com/')) throw Error('unexpected destination')
    return {ok:true,url,headers:new Headers(),text:()=> '| Claude API ID | `claude-opus-6-2` |'}
  }
  // The process dies right after it has put this file in place.
  const rename = fs.renameSync
  if (env.DIE) fs.renameSync = (from,to) => {
    rename(from,to)
    if (to.endsWith(env.DIE)) process.kill(process.pid,'SIGKILL')
  }
  const real = cp.execFileSync
  cp.execFileSync = (name,args,opts) => {
    if (name==='git' && !['push','fetch','clone'].includes(args[0])) return real(name,args,opts)
    if (name==='claude' && args.join(' ')==='auth status') return JSON.stringify({loggedIn:true,authMethod:env.METHOD??'claude.ai'})
    if (name!=='gh' || args.slice(0,3).join(' ')!=='api --hostname github.com') throw Error('unexpected command')
    return JSON.stringify(github(args[3].replace('repos/aiur-team/aiur/',''),args.slice(4)))
  }
  syncBuiltinESMExports()
}

function github(api,write) {
  const file = join(env.REMOTE,'comments.json'), lines = join(env.REMOTE,'lines')
  const notes = json(file,[])
  const posted = readdirSync(lines).map(name=>json(join(lines,name)))
  const user = {id:Number(env.ACCOUNT ?? 57),type:'User'}
  const path = 'issues/'+env.ISSUE
  const stamp = new Date(Date.now()).toISOString()
  const issues = JSON.parse(env.OFFERS ?? JSON.stringify([[env.ISSUE,env.TITLE]])).map(([number,title]) => {
    const comments = notes.length+posted.length
    return {number:Number(number),title,locked:false,body:'Fixture',
      updated_at:comments ? '2026-12-20T13:11:40Z' : '2026-12-20T13:10:30Z',
      state:'open',labels:JSON.parse(env.LABELS??'["donate:open","priority:1"]').map(name=>({name})),comments,assignees:env.OWNER ? [{id:Number(env.OWNER)}] : []}
  })
  if (write.length) {
    const body = write[3]?.slice(5)
    if (api!==path+'/comments' || write.length!==4 || write.slice(0,3).join(' ')!=='--method POST -f' ||
        !/^(?:I’m starting this Donate task with |Donate (?:pickup request|return) v1 )/.test(body)) throw Error('unexpected write')
    if (body.startsWith('I’m')) {
      const response = {id:100+notes.length,user,created_at:stamp,body}
      writeFileSync(file,JSON.stringify([...notes,response]))
      if (env.LOST) throw Error('lost response')
      return response
    }
    const id = 1000+posted.length+Number(env.ACCOUNT ?? 57)*1000
    const response = {id,user,created_at:stamp,updated_at:stamp,body,issue_url:'https://api.github.com/repos/aiur-team/aiur/'+path}
    // Like the real service, show other readers a complete comment or none.
    const draft = join(env.REMOTE,id+'.draft')
    writeFileSync(draft,JSON.stringify(response),{flag:'wx'})
    renameSync(draft,join(lines,id+'.json'))
    if (env.LOST) throw Error('lost response')
    return response
  }
  if (api==='user') return env.SIGNED_OUT ? {} : user
  if (api==='git/ref/heads/v1') return {object:{sha:env.LANDED && bases++ ? env.LANDED : env.BASE}}
  if (api==='contents/docs/product-review/queue/queue.json?ref=handoff%2Fv1-lead')
    // A later read in the same command can see a newer queue.
    return {type:'file',encoding:'base64',content:readFileSync(join(env.REMOTE,env.SWAP && reads++ ? env.SWAP : 'queue.json')).toString('base64')}
  const line = /^issues\/comments\/(\d+)$/.exec(api)
  if (line) return json(join(lines,line[1]+'.json'))
  const issue = issues.find(row=>api==='issues/'+row.number || api.startsWith('issues/'+row.number+'/'))
  if (issue && api==='issues/'+issue.number) return issue
  // A return can reach the ticket while the lead decides: just before or just after the last look at its comments.
  if (env.LATE && posted.some(row=>api.endsWith('since='+encodeURIComponent(row.created_at))) && ++looks===2) {
    if (env.LATE==='rival') {
      // Internal work that ignores the shared lock.
      const {location,task,release} = JSON.parse(env.RIVAL), desk = openDesk(location), row = desk.reserve(task)
      if (release) desk.acknowledge(row) && desk.returnEvidence(row,release) && desk.release(row,release)
      return posted
    }
    const arrive = () => renameSync(join(env.REMOTE,'late.json'),join(lines,'90001.json'))
    if (env.LATE==='before') return arrive(), readdirSync(lines).map(name=>json(join(lines,name)))
    return arrive(), posted
  }
  if (issue && api.startsWith('issues/'+issue.number+'/comments?per_page=100&since='))
    return env.HIDDEN ? [] : env.CROWDED ? Array(100).fill({}) : [...notes,...posted.filter(row=>row.issue_url.endsWith('/'+issue.number))]
  // Several open drafts of one donor, each with its own branch and files.
  const drafts = JSON.parse(env.PULLS ?? '[]').map(row => ({number:row.number,state:'open',merged:false,user:{...user,id:57},
    title:'Draft',body:'Refs #'+row.issue,base:{ref:'v1'},head:{ref:'donate/'+row.issue,sha:row.head},files:row.files}))
  const draft = drafts.find(row=>api==='pulls/'+row.number || api==='pulls/'+row.number+'/files?per_page=100')
  if (draft) return api.endsWith('100') ? draft.files.map(filename=>({filename,status:'added'})) : draft
  if (drafts.length && api==='pulls?state=open&base=v1&per_page=100') return drafts
  if (env.PUBLISHED) {
    const pr = {number:701,state:env.PR_STATE??'open',merged:false,auto_merge:null,user:{...user,id:57},comments:0,review_comments:0,
      base:{ref:'v1',sha:env.BASE,repo:{id:1241902373,full_name:'aiur-team/aiur'}},
      head:{ref:'donate/'+env.ISSUE,sha:env.PUBLISHED,repo:{fork:true,id:201,owner:{...user,id:57}}}}
    // The draft can get a new head between two reads.
    if (env.MOVED && api==='pulls/701' && heads++) return {...pr,head:{...pr.head,sha:env.MOVED}}
    if (api==='pulls/701' || api==='pulls/702') return pr
    if (/^pulls\/70[12]\/files\?per_page=100$/.test(api)) return JSON.parse(env.FILES).map(filename=>({filename,status:'added'}))
    if (api==='pulls/701/reviews?per_page=100') return [{id:1,body:'PRIVATE',
      state:env.REVIEW_STATE??'CHANGES_REQUESTED',user:{type:'User',id:1020682},commit_id:env.PUBLISHED}]
    if (api==='pulls/701/comments?per_page=100' || api==='issues/701/comments?per_page=100') return []
    if (api==='pulls?state=open&base=v1&per_page=100')
      return env.PR_STATE==='closed' ? [] : env.COMPETING ? [pr,{...pr,number:702}] : [pr]
  }
  if (api==='pulls?state=open&base=v1&per_page=100') return []
  if (issue && api==='issues/'+issue.number+'/dependencies/blocked_by?per_page=100') return []
  const need = /^issues\/(\d+)$/.exec(api)
  if (need) return {state:'closed',state_reason:'completed'}
  if (/^pulls\/\d+$/.test(api)) return {merged:true,base:{ref:'v1'}}
  throw Error('unexpected endpoint')
}

const plan = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const sources = [...['donate','group-build-order','group-queue','group-scheduler','work-claims'].map(name=>'components/'+name),
  'components/group-quota/windows.ts',
  // The Scheduler reads CI's import graph after V1 moved.
  'scripts/ci','scripts/api-docs','scripts/api-docs.mts','scripts/packages','docs/formal/catalog.mts',
  ...['graph.json','tracker.json','tools/allowed-paths.mjs','launch/order.json','launch/donate-scopes.json'].map(name=>plan+name)]
/** The published description of one ticket's bounded contribution. */
export const entry = ({issue,title,caller,files,needs=[],proofs={}}) =>
  [String(issue),{offered:true,holds:[],title,outcome:caller,files:[...files],needs:Object.fromEntries(needs.map(n=>[n,proofs[n] ?? 1]))}]

const write = (name,text) => {
  mkdirSync(dirname(name),{recursive:true})
  writeFileSync(name,text)
}

/**
 * One simulated project with one real desk. Each checkout runs the normal command line in its own process.
 * @param tasks - Every open ticket with its bounded contribution, in queue order.
 */
export function project(t,root,tasks) {
  const home = mkdtempSync(join(realpathSync(tmpdir()),'aiur-donor-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const remote = join(home,'remote'), seed = join(home,'seed'), lead = join(home,'lead')
  mkdirSync(join(remote,'lines'),{recursive:true})
  mkdirSync(lead,{mode:0o700})
  for (const name of sources) cpSync(join(root,name),join(seed,name),{recursive:true,filter:path=>!path.includes('node_modules')})
  const common = {PATH:process.env.PATH,HOME:home,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
    REMOTE:remote,...(env.AIUR_TYPESCRIPT && {AIUR_TYPESCRIPT:env.AIUR_TYPESCRIPT}),OFFERS:JSON.stringify(tasks.map(task=>[task.issue,task.title]))}
  const git = (cwd,...args) => execFileSync('git',args,{cwd,env:common,encoding:'utf8',stdio:'pipe'}).trim()
  git(seed,'init','-b','v1')
  const identity = cwd => { git(cwd,'config','user.name','Fixture'); git(cwd,'config','user.email','fixture@example.org') }
  identity(seed)
  // Git may otherwise repack the seed in the background while a checkout is cloned from it.
  git(seed,'config','gc.auto','0')
  git(seed,'config','maintenance.auto','false')
  git(seed,'add','.')
  git(seed,'commit','-m','base')
  common.BASE = git(seed,'rev-parse','HEAD')
  const order = tasks.map(task=>String(task.issue))
  const page = {project:'aiur',queue:'aiur/v1',revision:'r1',base:common.BASE,mode:'pickup',order,holds:[],
    priorities:Object.fromEntries(order.map(key=>[key,1])),dependencies:{},conflicts:[],claims:[],
    donations:Object.fromEntries(tasks.map(entry))}
  const publish = (patch={}) => write(join(remote,'queue.json'),JSON.stringify(Object.assign(page,patch)))
  publish()
  const node = ['--import',self]

  /** A separate clone with its own native session. Both stay with one GitHub account unless named otherwise. */
  function checkout(name,issue,account=57) {
    const cwd = join(home,name), profile = join(home,name+'-home')
    git(home,'clone','--quiet','--no-hardlinks',seed,cwd)
    identity(cwd)
    const id = 'aaaa0000-0000-0000-0000-'+String(account).padStart(12,'0')
    const mine = {...common,HOME:profile,CLAUDE_CODE_SESSION_ID:id,ISSUE:String(issue),TITLE:'',ACCOUNT:String(account)}
    const reset = new Date(Date.now()+36*3600000).toISOString()
    const usage = () => JSON.stringify({observedAt:new Date(Date.now()+Number(mine.SHIFT??0)).toISOString(),paidFallback:false,
      reset,remainingPercent:75-Number(mine.GIVEN??0),donatedPercent:Number(mine.GIVEN??0),otherWindows:[]})
    const session = () => write(join(profile,'.claude/projects/test',id+'.jsonl'),JSON.stringify({type:'assistant',sessionId:id,
      message:{model:'claude-opus-6-2',content:'PRIVATE'},timestamp:new Date(Date.now()+Number(mine.SHIFT??0)).toISOString()})+'\n')
    const command = args => [...node,'components/donate/donate.mjs',...args.map(String)]
    return {cwd,env:mine,git:(...args)=>git(cwd,...args),
      run(...args) {
        session()
        const {status,stdout,stderr} = spawnSync(process.execPath,command(args),{cwd,env:mine,input:usage(),encoding:'utf8',timeout:15000})
        return {ok:status===0,stdout,text:stdout+stderr,said:stdout+heard(stderr)}
      },
      /** Run the command after “Next:” exactly as printed, in a shell, with fresh readings in the donor's home. */
      follow(text) {
        session()
        write(join(profile,'usage.json'),usage())
        const line = /^Next: (?:wait a few minutes, then run: )?(.+)$/m.exec(text)?.[1]
        if (!line) throw Error('No next command in: '+text)
        const {status,stdout,stderr} = spawnSync('bash',['-c',line],{cwd,env:{...mine,NODE_OPTIONS:'--import '+self},encoding:'utf8',timeout:20000})
        return {ok:status===0,line,text:stdout+stderr}
      },
      /** Start without waiting, so two checkouts really overlap. */
      race(...args) {
        session()
        return new Promise(done=>{
          const child = spawn(process.execPath,command(args),{cwd,env:mine})
          let text = ''
          for (const stream of [child.stdout,child.stderr]) stream.on('data',part=>{ text+=part })
          child.on('close',code=>done({ok:code===0,text}))
          child.stdin.end(usage())
        })
      }}
  }
  const leadArgs = args => [...node,join(seed,'components/donate/desk.mts'),args[0],lead,...args.slice(1).map(String)]
  // After a landing this builds CI's import graph, which is slow on a busy machine.
  function desk(patch,...args) {
    const {status,stdout,stderr} = spawnSync(process.execPath,leadArgs(args),{cwd:seed,env:{...common,...patch},encoding:'utf8',timeout:60000})
    return answer(status,stdout,stderr)
  }
  /** The printed text of a command that also warns. */
  function deskText(...args) {
    const {stdout,stderr} = spawnSync(process.execPath,leadArgs(args),{cwd:seed,env:common,encoding:'utf8',timeout:60000})
    return stderr+stdout
  }
  const deskRace = (patch,...args) => new Promise(done=>{
    const child = spawn(process.execPath,leadArgs(args),{cwd:seed,env:{...common,...patch}})
    let out = '', err = ''
    child.stdout.on('data',part=>{ out+=part })
    child.stderr.on('data',part=>{ err+=part })
    child.on('close',code=>done(answer(code,out,err)))
  })
  const comments = () => readdirSync(join(remote,'lines')).map(name=>json(join(remote,'lines',name)))
  return {home,lead,seed,page,publish,checkout,desk,deskText,deskRace,comments,common,write}
}

// Real queued tickets with simulated file names. None of them is an example or has an original packet.
export const tasks = [
  {issue:10238,title:'Tickets · recover abandoned work',file:'components/group-tickets/examples/abandoned.test.mts'},
  {issue:10153,title:'V1 verification · compare coverage',file:'components/group-testing/examples/coverage.md'},
  {issue:10376,title:'Dashboard · Build navigation',file:'components/dashboard/examples/build/keyboard.mjs'},
].map(({file,...task})=>({...task,caller:'One bounded result for '+task.issue,files:[file],needs:[]}))
export const [first,second,third] = tasks
/** Milliseconds. */
export const hour = 3_600_000
/** Start with spare allowance only. */
export const begin = issue => ['start',issue,'--spare-only']

/** The simulated project with a new desk, and short ways to ask, decide and publish. */
export function setup(t,rows=tasks) {
  const world = project(t,join(import.meta.dirname,'../..'),rows)
  const location = createDesk(join(world.home,'desk.sqlite'),'1241902373')
  world.write(join(world.lead,'location.json'),JSON.stringify(location))
  const publish = (env={}) => world.publish({claims:world.desk(env,'claims').value})
  /** The requests of one ticket, as comment numbers. */
  const requests = issue => world.comments().filter(row=>row.body.startsWith('Donate pickup') &&
    row.issue_url.endsWith('/'+issue)).map(row=>row.id)
  const branch = (donor,issue) => donor.git('switch','-C','donate/'+issue)
  /** Publish an order in which this ticket comes first. */
  const front = ({issue}) => world.publish({order:[String(issue),...world.page.order.filter(key=>key!==String(issue))]})
  return {...world,location,publish,front,set:world.publish,requests,branch,desk:(...args)=>world.desk({},...args),deskAt:world.desk}
}

/** The newest return, as a comment number. */
export const given = w => w.comments().filter(row=>row.body.startsWith('Donate return')).sort((x,y)=>x.id-y.id).at(-1).id
/** Take the first ticket from request to published pickup. */
export function hold(w,donor) {
  w.branch(donor,first.issue)
  assert(donor.run('request',first.issue,'--post').ok)
  const {op} = w.desk('take',w.requests(first.issue).at(-1)).value
  w.publish()
  return op
}

if (env.REMOTE) install()
