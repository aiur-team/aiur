import assert from 'node:assert/strict'
import { test, beforeEach } from 'node:test'
import { resetState, S } from '../../priv/static/build-home/state.js'
import { match } from '../../priv/static/build-home/match.js'
import { markerHTML, receiveWorkflows, stageOptions, stageText, stagesOf } from '../../priv/static/build-home/workflow.js'

// #8852: the shapes `AiurWeb.Build.WorkflowStages.normalize/1` pushes as `build-workflows`.
const ladder = (stage, extra = {}) => ({ stage, status: 'ready', workflow: 'request-ladder', round: 1, returned_from: null, ...extra })
const ticket = id => ({ id, sec: 'plan', deps: [], also: [] })

beforeEach(() => resetState({}))

test('a request-ladder ticket shows its current stage on its Build node', () => {
  receiveWorkflows({ state: 'ok', tickets: { 801: [ladder('prototype_review', { status: 'waiting' })] } })
  assert.match(markerHTML('801'), /class="bd-wf" data-stage="prototype_review"[^>]*>prototype review<\/span>/)
  assert.equal(stageText('801'), 'Workflow stage prototype review')
  assert.equal(markerHTML('802'), '')
})

test('a round that came from a send-back shows the return arrow', () => {
  receiveWorkflows({ state: 'ok', tickets: { 801: [ladder('mock', { round: 2, returned_from: 'prototype_review' })] } })
  const html = markerHTML('801')
  assert.match(html, /class="bd-wf back"/)
  assert.match(html, /<b aria-hidden="true">↩<\/b>mock/)
  assert.match(html, /mock \(ready, round 2\) · returned from prototype review/)
  assert.equal(stageText('801'), 'Workflow stage mock, returned')
})

test('the stage filter narrows the view to tickets at that stage', () => {
  receiveWorkflows({ state: 'ok', tickets: { 801: [ladder('implementation')], 802: [ladder('mock')] } })
  assert.deepEqual(stageOptions().map(o => o[0]), ['implementation', 'mock'])
  S.f.stage = ['implementation']
  assert.equal(match(ticket('801')), true)
  assert.equal(match(ticket('802')), false)
  assert.equal(match(ticket('803')), false)
})

test('an unavailable engine renders no stage and matches no stage filter', () => {
  receiveWorkflows({ state: 'ok', tickets: { 801: [ladder('implementation')] } })
  receiveWorkflows({ state: 'unavailable', tickets: {} })
  assert.equal(markerHTML('801'), '')
  assert.equal(stagesOf('801'), null)
  S.f.stage = ['implementation']
  assert.equal(match(ticket('801')), false)
  // A malformed push is unavailable too, never an empty ok list.
  receiveWorkflows({ tickets: { 801: [ladder('implementation')] } })
  assert.equal(markerHTML('801'), '')
})

test('an unknown engine state never renders as a stage', () => {
  receiveWorkflows({ state: 'ok', tickets: { 801: [{ stage: null, status: 'unknown' }], 802: [ladder('mock'), { stage: null, status: 'unknown' }] } })
  assert.match(markerHTML('801'), /class="bd-wf unk" data-unknown="stage"[^>]*>stage unknown</)
  assert.doesNotMatch(markerHTML('801'), /data-stage=/)
  assert.deepEqual(stagesOf('801'), ['unknown'])
  assert.match(markerHTML('802'), /data-stage="mock"[^>]*>mock<\/span>/)
  assert.match(markerHTML('802'), /another stage unknown/)
  assert.deepEqual(stageOptions().map(o => o[1]), ['mock', 'Stage unknown'])
})
