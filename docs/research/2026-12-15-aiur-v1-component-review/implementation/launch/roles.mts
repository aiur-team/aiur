// Read only the requested role, including the common authorization preamble.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {posix} from 'node:path'

export function role(key?:string, directory='') {
  const text=readFileSync(new URL('ROLES.md',import.meta.url),'utf8').trim()
  // Resolve local guides from the checkout root. Keep V1 policy links pinned to their branch in the website mirror.
  const brief=text.replace(/\]\(([^:#()\s]+\.md)(#[^()\s]*)?\)/g,
    (_,file,anchor='')=>']('+posix.join(directory,file)+anchor+')')
  const [intro,...items]=brief.split(/^## /m)
  const names=items.map(t=>t.split('\n')[0])
  const list=names.join(', ')
  assert.deepEqual(names,['lead','research','code','review','design','image','audio'])
  if(!key)return intro.trim()+'\n\nChoose one · node docs/v1.mts role <name> · '+list
  const card=items[names.indexOf(key)]
  assert(card,'Choose one of '+list)
  return intro.trim()+'\n\n## '+card.trim()
}
