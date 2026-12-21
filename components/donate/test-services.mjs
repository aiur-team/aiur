// Preloaded only by cli.test.mjs in a temporary clone. All remote and account IO stays synthetic.
import cp from 'node:child_process'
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
  if (name!=='gh' || args.slice(0,-1).join(' ')!=='api --hostname github.com') throw Error('unexpected command')
  const api = args.at(-1).replace('repos/aiur-team/aiur/','')
  if (api==='user') return '{"id":57}'
  if (api==='git/ref/heads/v1') return JSON.stringify({object:{sha:env.BASE}})
  if (api==='issues/9061') return JSON.stringify({number:9061,title:env.TITLE,locked:false,
    updated_at:'2026-12-20T13:10:30Z',state:'open',labels:[{name:'donate:open'}],assignees:[{id:Number(env.OWNER??57)}]})
  if (api==='issues/9061/dependencies/blocked_by?per_page=100' || api==='pulls?state=open&base=v1&per_page=100') return '[]'
  throw Error('unexpected endpoint')
}
syncBuiltinESMExports()
