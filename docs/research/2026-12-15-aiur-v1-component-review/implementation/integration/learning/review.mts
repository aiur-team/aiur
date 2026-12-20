// Render the research evidence without mutating any tracker record.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {assessments,gaps} from './coverage.mts'
import {rows,repo} from '../model.mts'

const verdict = {gap:'Add a case', replay:'Reuse a check', local:'Keep local'}
const count = (v:string)=>assessments.filter(a=>a.verdict===v).length
const baseline = '7cba87c6212c12c2ce9411cb39c53484bc263700'
const lines = [
  '# Which checks need to survive the next change?', '',
  '[How to use the results](README.md) · [Ticket review](../README.md) · [Audit baseline]('+repo+'/tree/'+baseline+')','',
  'The review covered all '+rows.length+' parked tickets. Each component has **one** selected future change. '+
  'For that change, '+gaps.size+' components need a new example, '+count('replay')+' already have a reusable check and '+
  count('local')+' need only a local check. These are judgments about the written plan, never proof of a working release.','',
  'The letters below link to each original ticket and summarize its proposed checks, including the earlier peer review. Follow the issue number for the selected case. A change of evidence can warrant a new assessment. Keep the dated assessment intact.','',
  '## Missing examples','',
  '| Component | Parked issue | Acceptance addition for the existing fixture |',
  '| --- | --- | --- |',
  ...[...gaps.values()].map(r=>'| ['+r.id+'](#'+r.id.toLowerCase()+') | [#'+r.focus.ticket.tracker+']('+repo+'/issues/'+r.focus.ticket.tracker+') | '+r.check+' |'),
  '', '## Evidence by owner', ''
]
for (const r of assessments) {
  const t=r.focus
  const name=t.ticket.title.split(' — ')[0]
  assert(name,t.id)
  const packet = r.unit.map(u=>{
    const suffix=u.id.slice(-1)
    return '**['+suffix+'](../../tickets/'+u.id+'.md)** '+r.tickets[suffix]
  })
  lines.push('### '+r.id,'',
    '['+name+'](../../components/'+r.id+'.md) · **'+verdict[r.verdict]+'** · ['+t.id+'](../'+t.path+') · [#'+t.ticket.tracker+']('+repo+'/issues/'+t.ticket.tracker+')<br>',
    packet.join(' · ')+'<br>**When to revisit** — '+r.trigger+'<br>**Response** — '+r.response,'')
}
const file=join(import.meta.dirname,'AUDIT.md')
const output=lines.join('\n')
assert(output.trimEnd().split('\n').length<=500)
if (process.argv.includes('--write')) writeFileSync(file,output)
else assert(readFileSync(file,'utf8')===output,'Regenerate learning/AUDIT.md with node review.mts --write')
console.log(rows.length,'ticket observations,',assessments.length,'selected changes,',gaps.size,'new cases,',count('replay'),'existing checks,',count('local'),'local checks.')
