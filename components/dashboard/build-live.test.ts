import assert from 'node:assert/strict'
import test from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { snapshot } from './examples/build/owner.mts'
import { mountBuild } from './src/build.ts'
import { simulatedDOM } from './test/simulated-dom.ts'

test('Jump to live moves only the current board and never requests another projection',async t => {
  const root = simulatedDOM(t)
  const frame = await snapshot({ planningInput, projectPlanning })
  const life = new AbortController()
  let reads = 0, granted = true
  const board = mountBuild(root as unknown as HTMLElement,{
    binding:frame.binding, path:'/build', signal:life.signal, now:()=>frame.now,
    current:()=>granted ? frame.stamp : null,
    read() { reads++; return frame.answers[0] },
  })
  if (board === 'invalidRoute') assert.fail('Expected the authorized Build page')
  t.after(board.dispose)
  const live = root.querySelector('.bd-live'), vp = root.querySelector('.bd-vp')
  assert.ok(live && vp,'Kanban should expose Jump to live')
  const calls: ScrollToOptions[] = []
  Object.assign(vp,{ closest:()=>null, scrollTo:(options:ScrollToOptions)=>calls.push(options) })
  live.dispatchEvent(new Event('click'))
  assert.deepEqual(calls,[{top:0,behavior:'smooth'}])
  assert.equal(reads,1)
  granted = false
  live.dispatchEvent(new Event('click'))
  assert.equal(calls.length,1)
  assert.equal(root.querySelector('.bd-live'),null)
  assert.equal(reads,1)
})
