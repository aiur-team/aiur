// Read only the requested role, including the common authorization preamble.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

export function role(key?:string) {
  const text=readFileSync(new URL('ROLES.md',import.meta.url),'utf8').trim()
  const [intro,...items]=text.split(/^## /m)
  const names=items.map(t=>t.split('\n')[0])
  const list=names.join(', ')
  assert.deepEqual(names,['lead','research','code','review','design','image','audio'])
  if(!key)return intro.trim()+'\n\nChoose one · node docs/v1.mts role <name> · '+list
  const card=items[names.indexOf(key)]
  assert(card,'Choose one of '+list)
  return intro.trim()+'\n\n## '+card.trim()
}
