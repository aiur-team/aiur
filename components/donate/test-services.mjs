// Preloaded only by cli.test.mjs in a temporary clone. All remote and account IO stays synthetic.
import cp from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
const {env} = process
globalThis.fetch = async url => {
  if (!url.startsWith('https://platform.claude.com/')) throw Error('unexpected destination')
  return {ok:true,url,headers:new Headers(),text:()=> '| Claude API ID | `claude-opus-6-2` |'}
}
const real = cp.execFileSync
cp.execFileSync = (name,args,opts) => {
  if (name==='git' && !['push','fetch','clone'].includes(args[0])) return real(name,args,opts)
  if (name==='claude' && args.join(' ')==='auth status') return JSON.stringify({loggedIn:true,authMethod:env.METHOD??'claude.ai'})
  if (name!=='gh' || args.slice(0,3).join(' ')!=='api --hostname github.com') throw Error('unexpected command')
  const api = args[3].replace('repos/aiur-team/aiur/','')
  const path = 'issues/'+env.ISSUE
  const file = env.HOME+'/comments.json'
  const comments = existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : []
  const user = {id:57,type:'User'}
  const issue = {number:Number(env.ISSUE),title:env.TITLE,locked:false,body:'Fixture',
    updated_at:comments.length ? '2026-12-20T13:11:40Z' : '2026-12-20T13:10:30Z',
    state:'open',labels:[{name:'donate:open'},{name:'priority:1'}],comments:comments.length,assignees:env.OWNER ? [{id:Number(env.OWNER)}] : []}
  if (args.length > 4) {
    if (api!==path+'/comments' || args.length!==8 || args.slice(4,7).join(' ')!=='--method POST -f' ||
        !args[7].startsWith('body=I’m starting this Donate task with ')) throw Error('unexpected write')
    const response = {id:100+comments.length,user,created_at:new Date().toISOString(),body:args[7].slice(5)}
    writeFileSync(file,JSON.stringify([...comments,response]))
    if (env.LOST) throw Error('lost response')
    return JSON.stringify(response)
  }
  if (api==='user') return JSON.stringify(env.SIGNED_OUT ? {} : user)
  if (api==='git/ref/heads/v1') return JSON.stringify({object:{sha:env.BASE}})
  if (api===path) return JSON.stringify(issue)
  if (api==='issues?state=open&labels=donate%3Aopen&per_page=100') return JSON.stringify([issue])
  if (api.startsWith(path+'/comments?per_page=100&since=')) return JSON.stringify(env.HIDDEN ? [] : comments)
  if (env.PUBLISHED) {
    const pr = {number:701,state:'open',merged:false,auto_merge:null,user,comments:0,review_comments:0,
      base:{ref:'v1',sha:env.BASE,repo:{id:1241902373,full_name:'aiur-team/aiur'}},
      head:{ref:'donate/'+env.ISSUE,sha:env.PUBLISHED,repo:{fork:true,id:201,owner:user}}}
    if (api==='pulls/701') return JSON.stringify(pr)
    if (api==='pulls/701/reviews?per_page=100') return JSON.stringify([{id:1,body:'PRIVATE',
      state:env.REVIEW_STATE??'CHANGES_REQUESTED',user:{type:'User',id:1020682},commit_id:env.PUBLISHED}])
    if (api==='pulls/701/comments?per_page=100' || api==='issues/701/comments?per_page=100') return '[]'
    if (api==='pulls?state=open&base=v1&per_page=100')
      return JSON.stringify(env.COMPETING ? [pr,{...pr,number:702}] : [pr])
  }
  if (api===path+'/dependencies/blocked_by?per_page=100' || api==='pulls?state=open&base=v1&per_page=100') return '[]'
  throw Error('unexpected endpoint')
}
syncBuiltinESMExports()
