// Offline planning only. Match each recommendation to its filed owner.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {graph, inventory, read} from '../tools/graph.mts'

const labels={Lean:'Lean model', TLC:'TLA+ model checked by TLC', Kani:'Kani on Rust', Test:'Direct test'}
type Row={ticket:string,method:keyof typeof labels,rule:string,how:string,boundary:string}
export const rows:Row[]=read('integration/methods.json')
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
      const name=inventory.find((x:{id:string})=>x.id===id).name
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
  for(const t of graph.tickets){
    const selected=rows.some(r=>r.ticket===t.id)
    assert.equal(!!note(t.id),selected)
    assert(note(t.component))
  }
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  if(process.argv.includes('--write'))writeFileSync(path,render())
  checkMethods()
  console.log(rows.length,'recommendations. Four invalid edits rejected.')
}
