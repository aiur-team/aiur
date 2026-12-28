import assert from 'node:assert/strict'
import test from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { snapshot } from './examples/build/owner.mts'
import { mountBuild } from './src/build.ts'
import { simulatedDOM } from './test/simulated-dom.ts'

test('Kanban shares an authorized model without a percentage and forgets it on refresh',async t => {
  const root = simulatedDOM(t)
  const frame = await snapshot({ planningInput,projectPlanning })
  const life = new AbortController()
  const { evidence, assigned } = frame
  let reads = 0, model = 'Aurora'
  const board = mountBuild(root as unknown as HTMLElement,{
    binding:frame.binding, path:'/build', signal:life.signal, now:()=>frame.now,
    current:()=>frame.stamp, read:()=>frame.answers[0],
    runs:{
      pin:()=>assigned,
      read() {
        reads++
        return { ...evidence, model, source:{ ...evidence.source, progress:null } }
      },
    },
  })
  if (board === 'invalidRoute') assert.fail('Expected the authorized Build page')
  t.after(board.dispose)
  const row = () => root.querySelector('.bd-card.now')!
  const details = () => row().querySelector('.bd-in')!.title
  assert.equal(row().querySelector('.kb-meta')?.textContent,'Aurora')
  assert.match(details(),/Paused.*Model Aurora/)
  assert.doesNotMatch(details(),/Running|%|sample-run/)
  assert.equal(row().querySelector('.bd-bar,.bd-cx'),null)
  assert.equal(reads,1)
  model = 'untrusted\nlabel'
  assert(board.refresh())
  assert.equal(row().querySelector('.kb-meta')?.textContent,'general')
  assert.doesNotMatch(details(),/Model|Aurora|untrusted/)
  model = 'Sol'
  evidence.key.attempt = 'replaced'
  assert(board.refresh())
  assert.doesNotMatch(details(),/Sol|Model/)
  assert.equal(reads,3)
  life.abort()
  assert.equal(root.querySelector('.kb'),null)
})
