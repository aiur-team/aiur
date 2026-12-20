// Run directly, or through ../check.mts. Refresh with --write.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { plan } from '../../tools/graph.mts'
import { repo, tickets } from '../model.mts'
import { modes, records } from './records.mts'

const base='be7cbcfdd44cc6e2a078aaeb37035d4e89e77546'
const directory=import.meta.dirname
const root=resolve(directory,'../../../../../..')
const rows=records(directory)
const counts=Object.entries(modes).map(([mode,title])=>[title,rows.filter(r=>r.mode===mode).length])
const lines=[
  '# Project guidance by component','',
  '[Start with one project](../STEERING.md) · [Host comparison](../EMBEDDED.md) · [Working V0 paths](../STEERING-EVIDENCE.md) · [Two-host experiment](HOST-PROBE.md)','',
  'Each entry identifies the one operation where project preferences matter most or where a preference must have no effect. This classification is independent of the five engineering levels. A policy engine can enforce a fixed rule while its explanatory skill uses judgment.','',
  '| Primary responsibility | Components |','| --- | ---: |',
  ...counts.map(([name,n])=>'| '+name+' | '+n+' |'),'',
  'Use one example in the linked ticket when its boundary changes. Each source shows an existing mechanism or failure in V0. Each test describes a proposed obligation. These are alternatives to duplicating cross-product tests at every layer.',''
]
for (const r of rows) {
  const item=plan.tickets.find(t=>t.id===r.id)
  const t=tickets.get(r.ticket)
  assert(item && t && t.component===r.id,r.id+' ticket')
  const match=r.evidence.match(/^([\w./-]+)#L(\d+)(?:-L(\d+))?$/)
  assert(match && !match[1].startsWith('/') && !match[1].includes('..'),r.evidence)
  const [,path,first,last=first]=match
  assert(+first>0 && +last>=+first && Number.isSafeInteger(+last),r.evidence)
  if (!process.argv.includes('--plan')) {
    const text=readFileSync(join(root,path),'utf8').trimEnd().split('\n')
    assert(+last<=text.length && text.slice(+first-1,+last).join('').trim(),r.evidence)
  }
  lines.push('### '+r.id,'',
    '**['+item.title+'](../../components/'+r.id+'.md) · '+modes[r.mode]+'**. '+r.preference+' '+r.boundary,'',
    '**[Test '+r.ticket+']('+repo+'/issues/'+t.tracker+')**. '+r.proof+' [V0 evidence]('+repo+'/blob/'+base+'/'+r.evidence+')','')
}
const file=join(directory,'README.md')
const result=lines.join('\n')
if (process.argv.includes('--write')) writeFileSync(file,result)
else assert(readFileSync(file,'utf8')===result,'Regenerate project guidance with steering/review.mts --write')
console.log('Project guidance',Object.fromEntries(counts))
