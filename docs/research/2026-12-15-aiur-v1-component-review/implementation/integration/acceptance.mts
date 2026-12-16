// Render the dated addition to a filed issue. No tracker writes.
import assert from 'node:assert/strict'
import {byTicket,repo} from './model.mts'
const first='0d6af619227bd8b5ed8d431a585abd48656e7936'
const batch='637080fbe2af28cf8e1e4cfc10710d01adc0b2ae'
const queueReview='331aa653b30c5ddbd6d601dabc0ebba734ce2745'
const throughputReview='ba4455b285a5479983b82e66cce4d859f8be1c87'
export const revision='92b66c774716751c91f115b24716e463956f1455'
const queueUpdate=new Set(['03-C','06-A','10-C','11-A','11-B','11-D','34-B'].map(s=>'V1-'+s))

export function reviewed(id:string,original:string){
  const row=byTicket.get(id)
  if(!row.affected)return original
  const history=row.direct.length+row.indirect.length
  const proof=history?'Check only this slice of the linked cases. Simulate peers.':'Keep peer checks local.'
  const ogm=[...row.direct,...row.indirect].filter(c=>c.file==='ogm')
  const throughput=ogm.some(c=>c.source.includes('/OGM-THROUGHPUT.md#'))
  const compare=id==='V1-11-D'
  const pinned=compare?revision:throughput?throughputReview:ogm.length?queueReview:queueUpdate.has(id)?batch:first
  const base=repo+'/blob/'+pinned+'/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/'
  const focus=ogm.length?' · '+ogm.map(c=>c.key).join(', '):''
  const anchor='[Boundary check'+(history?' and '+history+' case'+(history===1?'':'s'):'')+focus+']('+base+row.path+')'
  const comparison=compare?' Use [GitHub queue behavior]('+base+'QUEUE.md) as the baseline. Compare combined candidates in fixtures only. Keep per-PR evidence and one landing authority.':''
  const updated=original
    .replace('No sibling features, speculative abstractions, incidental dependencies, services or extra states. Stop after the example passes.',
      'No sibling features, extra dependencies, services or states. Stop after verification.')
    .replace('Reuse any passing behavior. Limit this ticket to the V1 example.','Reuse passing behavior.')
    .replace('Refresh owner and callers on pickup. Use a fixture for unavailable peers. Stop on conflicting ownership. Follow the [scope and performance rule]',
      'Recheck callers. Stop on ownership conflict. Follow the [scope rule]')
    .replace('Show the smallest direct alternative and one failure or recovery case. Run affected checks. Distinguish simulated and live evidence.',
      (row.change?row.check+'\n- [ ] ':'')+anchor+'. '+proof+comparison+' Compare the direct path. Mark simulations.')
    .replace('Report surface and cost changes. Keep optimizations only with repeatable measured gains, equivalent results and intact recovery. Provide a reason if timing cannot apply.',
      'Report cost and surface changes. Require repeatable gains, equal results and intact recovery for optimization. Explain missing timing.')
    .replace('Two hosts claiming one task → one worker.', 'Two hosts contesting one scope → one grant.')
  const compact=updated.replace(/\]\(https:\/\/[^)]+\)/g,']()')
  assert(updated.includes(anchor) && updated.includes('Parked for research.'),id)
  assert(compact.split(/\s+/).length<=350 && compact.length<=3000,id+' length '+compact.length)
  return updated
}
