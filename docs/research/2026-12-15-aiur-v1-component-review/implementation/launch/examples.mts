// Extra examples for interpreting existing tickets. No new dependencies or acceptance authority.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

export type Example = {
  id: string, trial: string | null, decision: string, cases: Record<string,[string,string]>
}
type Ticket = { id: string, component: string, tracker: number | null, title: string }
export const ranges = ['01-13','14-26','27-39','40-52','53-65','66-78']

export function validate(rows: Example[], tickets: Ticket[]) {
  const ids = [...new Set(tickets.map(t=>t.component))]
  assert.equal(ids.length,78)
  assert.deepEqual(rows.map(r=>r.id),ids,'Component coverage')
  const inputs = new Set<string>()
  for (const row of rows) {
    const keys = tickets.filter(t=>t.component===row.id).map(t=>t.id)
    assert.deepEqual(Object.keys(row.cases),keys,row.id+' ticket coverage')
    assert(row.trial===null || keys.includes(row.trial),row.id+' dependency trial owner')
    function prose(text: string, min: number, max: number) {
      assert(typeof text==='string' && text.trim().length>=min && text.length<=max &&
        !/[<>|\n\r\x60]|\{\{|chatgpt\.com\/c\/|chatgpt\.site/i.test(text),row.id+' case text')
    }
    prose(row.decision,55,310)
    for (const key of keys) {
      const pair=row.cases[key]
      assert(Array.isArray(pair) && pair.length===2,key+' example')
      for (const piece of pair) prose(piece,12,215)
      assert(!inputs.has(pair[0]),key+' repeated example')
      inputs.add(pair[0])
    }
  }
  assert.equal(inputs.size,285)
}

export function loadExamples(root: string) {
  const read = (file:string) => JSON.parse(readFileSync(join(root,file),'utf8'))
  const tickets: Ticket[] = read('graph.json').tickets
  const examples: Example[] = ranges.flatMap(range => {
    const part = read('launch/cases/'+range+'.json')
    assert.equal(part.length,13,range)
    return part
  })
  validate(examples,tickets)
  return {tickets, examples}
}
