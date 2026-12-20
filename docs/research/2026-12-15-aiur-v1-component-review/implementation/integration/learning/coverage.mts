// One sampled change per component. The ticket observations describe the
// planning baseline. Only a gap contributes a new, bounded acceptance case.
import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import {join} from 'node:path'
import {groups, rows} from '../model.mts'

type Assessment = {
  id: string, tickets: Record<string,string>, focus: string,
  verdict: 'gap' | 'replay' | 'local', trigger: string, response: string, check?: string
}
const dir = import.meta.dirname
assert.deepEqual(readdirSync(dir).filter(f=>f.endsWith('.json')).sort(),groups.map(g=>g+'.json'))
export const assessments = groups.flatMap(group => {
  const data: Assessment[] = JSON.parse(readFileSync(join(dir,group+'.json'),'utf8'))
  const expected = rows.filter(r=>r.group===group)
  assert.deepEqual(data.map(r=>r.id),[...new Set(expected.map(r=>r.ticket.component))])
  return data.map(r=>{
    const unit = expected.filter(t=>t.ticket.component===r.id)
    assert.deepEqual(Object.keys(r.tickets),unit.map(t=>t.id.slice(-1)),r.id)
    const focus = unit.find(t=>t.id.endsWith('-'+r.focus))
    assert(focus && ['gap','replay','local'].includes(r.verdict),r.id)
    assert.equal(r.verdict==='gap',r.check!==undefined,r.id)
    for(const s of [r.trigger,r.response,...Object.values(r.tickets),...(r.check===undefined?[]:[r.check])])
      assert(s.trim() && !/[\r\n|]/.test(s),r.id)
    return {...r,unit,focus}
  })
})
assert.deepEqual(assessments.flatMap(r=>r.unit.map(t=>t.id)),rows.map(t=>t.id))
export const gaps = new Map(assessments.filter(r=>r.verdict==='gap').map(r=>[r.focus.id,r]))
