import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const root = pathToFileURL(process.cwd() + '/components/')
const {analyzeOrder} = await import(new URL('group-build-order/planner/analyzeOrder.ts', root))
const {readQueueGroups, editQueue} = await import(new URL('group-queue/src/queue.ts', root))
const order = ['01a','01b','01c','02','03','04'].map(k=>'10456.'+k)
const [lead, offers, claim, pick, verify, trial] = order
const revision = '10456.1', queue = 'aiur/v1', project = 'aiur'
const plan = analyzeOrder({revision,tickets:order.map(id=>({id})),gates:[],edges:[[pick,lead],[pick,offers],[verify,pick],[verify,claim],[trial,verify]].map(([from,to])=>({from,to,kind:'depends_on'}))})
assert(plan.ok)
const holds = [...new Set(plan.holds.map(h=>h.ticket))]
const snapshot = {revision,queue,order,holds,weights:{aiur:1},weeklyBps:{},accounts:[],projects:Object.fromEntries(order.map(i=>[i,project]))}
const store = {allowed:key=>key===queue,read:()=>snapshot}
assert.deepEqual(editQueue({...snapshot,expected:revision,key:'check',preview:true},store),{revision,changed:[]})
const check = readQueueGroups({queue,project,expected:revision},store)
assert.deepEqual(check.order, order)
assert.deepEqual(check.order.filter(k=>!holds.includes(k)),plan.waves[0])
console.log(JSON.stringify({revision,priority:1,order:check.order,holds,waves:plan.waves}))
