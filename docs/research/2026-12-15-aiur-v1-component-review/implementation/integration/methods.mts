// Offline planning only. Match each recommendation to its filed owner.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {graph, inventory, read, root} from '../tools/graph.mts'
import {displayName} from '../tools/presentation.mjs'
import {methodLabels as labels, loadChecks, validateWorkflows, type Method as Row} from '../launch/examples.mts'

export const {methods:rows,workflows,handoffs}=loadChecks(root,graph.tickets)
const byTicket=new Map(graph.tickets.map(t=>[t.id,t]))
const path=new URL('METHODS.md',import.meta.url)

// Share the prior observations between the offline brief and its assigned unit.
export const probes:Record<string,string[]>={
  'V1-01-B':['GRAPHS.md#provider-loops'],
  'V1-01-C':['RUNNER.md'],
  'V1-02-B':['CACHE.md'],
  'V1-03-C':['CLAIMS.md','LEASE.md'],
  'V1-09-B':['TYPESCRIPT.md'],
  'V1-10-C':['LIFT.md'],
  'V1-19-B':['GRAPHS.md#when-two-workers-see-the-same-work'],
  'V1-19-D':['GRAPHS.md#durable-workflow-recovery'],
  'V1-39-B':['FORMAL.md#kani-and-the-actual-rust-function'],
  'V1-40-B':['GROUPED.md','IMPACT-CHECKS.md','GRAPHS.md#cost-of-nine-planning-waves'],
  'V1-77-A':['EVIDENCE.md','PORTABLE.md','TRANSFER.md']
}

export function validateMethods(input:Row[]){
  assert.equal(input.length,inventory.length)
  input.forEach((r,i)=>{
    const t=byTicket.get(r.ticket)
    assert(t && t.component==='BO-'+String(i+1).padStart(2,'0'),r.ticket+' wrong component or order')
    assert(Object.hasOwn(labels,r.method),r.ticket)
    assert.equal(r.when!==undefined,r.method!=='Test',r.ticket+' conditional method')
    const parts=[r.rule,r.model,r.assumes,r.how,r.boundary]
    if(r.when!==undefined)parts.push(r.when)
    for(const v of parts)assert(typeof v==='string' && v.trim() && !/[<>|\r\n]/.test(v),r.ticket)
    const sides=r.model.split(' → ')
    assert(sides.length===2 && sides.every(side=>side.trim()),r.ticket+' model needs input → output')
  })
}

const choice=(id:string)=>rows.find(r=>r.ticket===id || byTicket.get(r.ticket)?.component===id)
const condition=(when:string)=>when[0].toLowerCase()+when.slice(1)

export function verificationCue(id:string,format:'review'|'design'='review'){
  const row=choice(id)
  if(!row)return ''
  const issue='#'+byTicket.get(row.ticket)!.tracker
  const method=row.when?'Optional '+labels[row.method]:'Direct test'
  if(format==='review')return 'Rule '+issue+' · '+row.rule+' '+method+'.'
  const step=row.when?'Direct test first. '+method+' if '+condition(row.when):method
  return '**[Rule to check](../integration/VERIFICATION.md#design-for-verification)** · '+
    row.rule+' '+step+'. ['+issue+'](#'+row.ticket.toLowerCase()+')'
}

export function note(id:string,format:'detail'|'brief'='detail'){
  const row=choice(id)
  if(!row)return ''
  const method=row.when?'Optional '+labels[row.method]+' if '+condition(row.when):labels.Test
  const intro='Suggested check · '+row.ticket+' · '+method
  if(format==='brief'){
    const owner=byTicket.get(row.ticket)!.component
    return intro+'\n'+row.rule+'\nModel, assumptions and caller check · node docs/v1.mts '+owner+
      (row.when?' · /aiur-component-test formal is optional.':'')
  }
  return [
    intro,
    '- Rule · '+row.rule,
    '- Model · '+row.model,
    '- Assumes · '+row.assumes,
    '- Challenge · '+row.how,
    '- Caller check · '+row.boundary,
    row.when?'- /aiur-component-test formal adds no scope or required checks.':''
  ].filter(Boolean).join('\n')
}

function examples(data:typeof workflows,label:string,id:string){
  return data.filter(r=>r.ticket===id || byTicket.get(r.ticket)?.component===id)
    .map(r=>label+' · '+r.ticket+' · '+r.check).join('\n')
}

export const workflowNote=(id:string)=>examples(workflows,'Workflow example',id)
export const handoffNote=(id:string)=>examples(handoffs,'Parallel work',id)

function render(){
  validateMethods(rows)
  const lines=['# One verification decision per Aiur component','',
    'Generated from [methods.json](methods.json) and the [ticket graph](../graph.json) with `node methods.mts --write` in this directory.',
    'Start with the direct caller test in every row. [Design for verification](VERIFICATION.md#design-for-verification) by separating a rule, its inputs and the assumptions a real caller must check. Each condition identifies when to consider the [optional formal skill](VERIFICATION.md#one-procedure-for-any-repository). See the [decision guide](ASSURANCE.md) for evidence and limits. A recommendation grants no new scope.','',
    '**'+rows.filter(r=>r.when).length+' conditional candidates** · '+rows.filter(r=>!r.when).length+' direct checks only. A row describes one operation, never a verified component.','']
  const languages:{id:string,primary:string}[]=read('../../2026-12-17-reuse-options/languages.json')
  const byOwner=new Map(languages.map(l=>[l.id,l.primary]))
  const byLanguage=Map.groupBy(rows,r=>byOwner.get(byTicket.get(r.ticket)!.component))
  assert(!byLanguage.has(undefined),'Missing language decision')
  lines.push('## By implementation choice','',
    'The [implementation recommendation](../../../2026-12-17-reuse-options/languages.json) describes the package. A verifier can check a rule separately. For instance, Lean can check a reference calculation without becoming a TypeScript runtime dependency.','',
    '| Primary choice | Owners | Direct only | TLC | Lean | Kani |',
    '| --- | ---: | ---: | ---: | ---: | ---: |')
  for(const [language,group] of [...byLanguage].sort((a,b)=>b[1].length-a[1].length)){
    const counts=['Test','TLC','Lean','Kani'].map(m=>group.filter(r=>r.method===m).length)
    assert.equal(counts.reduce((a,b)=>a+b,0),group.length)
    lines.push('| '+[language,group.length,...counts].join(' | ')+' |')
  }
  lines.push('')
  for(const [method,title] of Object.entries(labels)){
    const chosen=rows.filter(r=>r.method===method)
    lines.push('## '+title+' · '+chosen.length,'',
      '| Component and candidate unit | Rule to protect | How to challenge it | Remaining check |',
      '| --- | --- | --- | --- |')
    for(const r of chosen){
      const t=byTicket.get(r.ticket)!
      const id=t.component
      const name=displayName(inventory.find((x:{id:string})=>x.id===id))
      const links='['+id+' · '+name+'](../components/'+id+'.md#'+r.ticket.toLowerCase()+') · [#'+t.tracker+'](https://github.com/aiur-team/aiur/issues/'+t.tracker+') · '+r.ticket+' · `'+t.symbol+'`'
      const rule=r.rule+'<br>**Model** '+r.model+'<br>**Assumes** '+r.assumes
      lines.push('| '+[links,r.when?'**'+r.when+'.** '+rule:rule,r.how,r.boundary].join(' | ')+' |')
    }
    lines.push('')
  }
  return lines.join('\n')
}

export function checkMethods(){
  assert.equal(readFileSync(path,'utf8'),render(),'Refresh METHODS.md from methods.json')
  for(const change of [{ticket:rows[1].ticket},{ticket:'V1-01-Z'},{method:'Other'},{how:''}]){
    assert.throws(()=>validateMethods([{...rows[0],...change} as Row,...rows.slice(1)]))
  }
  for(const change of [{ticket:workflows[1].ticket},{ticket:'V1-01-Z'},{check:''},{check:'<script>'}]){
    assert.throws(()=>validateWorkflows([{...workflows[0],...change},...workflows.slice(1)],graph.tickets))
  }
  for(const t of graph.tickets){
    const check=workflows.find(r=>r.ticket===t.id)
    assert.equal(!!workflowNote(t.id),!!check,t.id)
    if(check)assert(workflowNote(t.component).includes(check.check),t.id)
    const handoff=handoffs.find(r=>r.ticket===t.id)
    assert.equal(!!handoffNote(t.id),!!handoff,t.id)
    if(handoff)assert(handoffNote(t.component).includes(handoff.check),t.id)
    const selected=rows.some(r=>r.ticket===t.id)
    assert.equal(!!note(t.id),selected)
    assert(note(t.component))
  }
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  if(process.argv.includes('--write'))writeFileSync(path,render())
  checkMethods()
  console.log(rows.length,'recommendations and',workflows.length,'workflow checks and',handoffs.length,'handoffs. Eight invalid edits rejected.')
}
