// Read the frozen sample or pass a new selection.mts result. No tool installation required.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

type Block={order:string,ns:number[]}
type Sample={keys:string[],blocks:Block[]}
const data=JSON.parse(readFileSync(process.argv[2]||new URL('samples.json',import.meta.url),'utf8'))
function summarize(name:string,{keys,blocks}:Sample){
  const expected=['bash','rust','node','resident']
  if(name!=='pane')expected.push('grep')
  assert.deepEqual(keys,expected)
  assert.equal(blocks.length,40)
  const n=keys.length
  for(const [i,{order,ns}] of blocks.entries()){
    const k=i%n, sequence=[...keys.slice(k),...keys.slice(0,k)]
    assert.equal(order,(Math.floor(i/n)%2 ? sequence.reverse():sequence).join(','))
    assert(ns.length===n && ns.every(v=>Number.isSafeInteger(v)&&v>0&&v<5e9))
  }
  for(const [j,key] of keys.entries()){
    const ms=blocks.map(b=>b.ns[j]/1e6).sort((a,b)=>a-b)
    console.log(name,key,'median',ms[19].toFixed(2),'p95',ms[37].toFixed(2),'ms')
  }
}
for(const key of ['pane','small','large'])summarize(key,data[key])
// Upper binomial tail at p=0.5 for the predeclared primary comparison.
const rows:Block[]=data.pane.blocks
const wins=rows.filter(r=>r.ns[0]*10<r.ns[2]*9).length
let term=1,tail=0
for(let k=0;k<=40-wins;k++){
  tail+=term
  term=term*(40-k)/(k+1)
}
const p=tail/2**40
const p95=(j:number)=>rows.map(r=>r.ns[j]).sort((a,b)=>a-b)[37]
console.log('Pane vs fresh Node',{wins,p,passesScreen:p<=.05 && p95(0)<=p95(2)})
