import assert from 'node:assert/strict'
import test from 'node:test'
import { projectDetail } from '../ticket-details/src/detail.ts'
import { transcript } from './src/build-ticket-views.ts'
import { simulatedDOM } from './test/simulated-dom.ts'

const key = { project:'game', repository:'app', ticket:'1', generation:'first' }
const entry = (id:number) => ({ id:String(id), attempt:'current', atMs:null, text:'Message '+id })
const history = { entries:Array.from({length:62},(_,i)=>i===4 ? {...entry(i),attempt:null} : entry(i)), cursor:'more', gap:true }

test('the ticket map follows only this page and the operator labels authorized for this attempt', t=>{
  simulatedDOM(t)
  const detail = projectDetail(key,0,{
    replies:{status:'read',key,observedMs:0,value:[
      {id:'0',attempt:'current',worker:'Robin',queued:true},
      {id:'2',attempt:'other',worker:'Robin',queued:true},
      {id:'3',attempt:'current',worker:'Robin',queued:true},
    ]},
  })
  assert(detail!=='invalid')
  const load = async()=>assert.fail('The map cannot request an earlier page')
  const { log,position } = transcript('chat',history,detail,load,{scope:'ticket'})
  const life = new AbortController()
  position!.observe(life.signal)
  const map = log.querySelector('.cv-map')
  assert(map,'an authorized ticket chat has a map')
  assert.equal(map.querySelectorAll('.mm-b').length,60)
  assert.equal(map.querySelectorAll('.k-op').length,1)
  assert.equal(map.querySelectorAll('.k-activity').length,1)
  assert.equal(map.querySelectorAll('.k-say').length,58)
  assert.equal(map.querySelector('.mm-b')!.classList.contains('k-op'),false)
  assert.equal(map.querySelectorAll('.cv-op,.cv-say').length,0,'no second transcript')
  log.querySelector('.cv-more')!.dispatchEvent(new Event('click'))
  assert.equal(map.querySelectorAll('.mm-b').length,2)
  assert.equal(map.querySelectorAll('.k-activity').length,0)
  assert.equal(map.querySelector('.mm-b')!.classList.contains('k-op'),true)
  life.abort()
  assert.equal(log.querySelector('.cv-map'),null)
  assert.equal(map.querySelectorAll('.mm-b').length,0)
})

test('no ticket map for a different history or the separate Executor footer',t=>{
  simulatedDOM(t)
  const detail = projectDetail(key,0,{})
  assert(detail!=='invalid')
  for (const source of ['timeline','review','chat']) {
    const { log } = transcript(source,history,detail,async()=>null,source==='chat' ? {} : undefined)
    assert.equal(log.querySelector('.cv-map'),null)
  }
})
