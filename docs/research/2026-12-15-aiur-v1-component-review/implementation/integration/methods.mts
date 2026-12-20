// Offline planning only. Match each recommendation to its filed owner.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {graph, inventory, root} from '../tools/graph.mts'
import {displayName} from '../tools/presentation.mjs'
import {methodLabels as labels, loadChecks, validateWorkflows, type Method as Row} from '../launch/examples.mts'

export const {methods:rows,workflows,handoffs}=loadChecks(root,graph.tickets)
const byTicket=new Map(graph.tickets.map(t=>[t.id,t]))
const path=new URL('METHODS.md',import.meta.url)

function validate(input:Row[]){
  assert.equal(input.length,inventory.length)
  input.forEach((r,i)=>{
    const t=byTicket.get(r.ticket)
    assert(t && t.component==='BO-'+String(i+1).padStart(2,'0'),r.ticket+' wrong component or order')
    assert(Object.hasOwn(labels,r.method),r.ticket)
    for(const v of [r.rule,r.how,r.boundary])assert(v?.trim() && !/[|\n]/.test(v),r.ticket)
  })
}

export function note(id:string){
  const row=rows.find(r=>r.ticket===id || byTicket.get(r.ticket)?.component===id)
  if(!row)return ''
  return 'Suggested check · '+row.ticket+' · '+labels[row.method]+' · '+row.rule+' '+row.how+' '+row.boundary+
    (row.method==='Test'?'':' Research only. No extra paths or required checks.')
}

function examples(data:typeof workflows,label:string,id:string){
  return data.filter(r=>r.ticket===id || byTicket.get(r.ticket)?.component===id)
    .map(r=>label+' · '+r.ticket+' · '+r.check).join('\n')
}

export const workflowNote=(id:string)=>examples(workflows,'Workflow example',id)
export const handoffNote=(id:string)=>examples(handoffs,'Parallel work',id)

function render(){
  validate(rows)
  const lines=['# One verification decision per Aiur component','',
    'Generated from [methods.json](methods.json) and the [ticket graph](../graph.json) with `node methods.mts --write` in this directory.',
    'See [how to choose](ASSURANCE.md) and the [verification procedure](VERIFICATION.md). Each entry targets one decision. Existing tests and live checks still apply. These recommendations grant no new scope.','']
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
      lines.push('| '+[links,r.rule,r.how,r.boundary].join(' | ')+' |')
    }
    lines.push('')
  }
  return lines.join('\n')
}

export function checkMethods(){
  assert.equal(readFileSync(path,'utf8'),render(),'Refresh METHODS.md from methods.json')
  for(const change of [{ticket:rows[1].ticket},{ticket:'V1-01-Z'},{method:'Other'},{how:''}]){
    assert.throws(()=>validate([{...rows[0],...change} as Row,...rows.slice(1)]))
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
