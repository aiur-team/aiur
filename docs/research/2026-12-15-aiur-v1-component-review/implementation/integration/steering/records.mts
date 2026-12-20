// One question per proposed component. Only project advice and host responsibilities go to public guides.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const modes = {
  advise: 'Use judgment',
  carry: 'Carry selected context',
  observe: 'Supply evidence',
  invariant: 'Keep behavior fixed'
}
export type RecordRow = {
  id: string, mode: keyof typeof modes, preference: string,
  boundary: string, proof: string, evidence: string, ticket: string
}

export function records(directory: string) {
  const rows: RecordRow[] = ['01-26','27-52','53-78'].flatMap(name =>
    JSON.parse(readFileSync(join(directory, name + '.json'),'utf8')))
  assert.equal(rows.length,78)
  rows.forEach(({ id, mode, preference, boundary, proof },index) => {
    assert.equal(id,'BO-'+String(index+1).padStart(2,'0'))
    assert(Object.hasOwn(modes,mode), id)
    for (const value of [preference,boundary,proof]) {
      assert(value?.trim() && !/[\n\r<>|{}\[\]]/.test(value), id+' invalid text')
    }
  })
  return rows
}
