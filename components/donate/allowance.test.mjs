import test from 'node:test'
import assert from 'node:assert/strict'
import { allowance } from './allowance.mjs'

const now = Date.parse('2026-12-21T00:00:00Z')
const minutes = n => new Date(now + n*60_000).toISOString()
const weekly = {
  observedAt:minutes(0), paidFallback:false, reset:minutes(72*60),
  remainingPercent:100, donatedPercent:0, otherWindows:[],
}
const preview = patch => allowance({...weekly, ...patch}, now)

test('weekly tiers release spare points gradually under one cumulative cap', () => {
  assert.deepEqual(preview(), {
    advisory:true, stageHours:72, protectedPercent:80,
    windows:[{reset:weekly.reset, availablePercent:20}],
    stopAt:minutes(15), nextCheckAt:minutes(24*60),
  })
  const dayTwo = preview({reset:minutes(48*60), remainingPercent:50, donatedPercent:20})
  assert.equal(dayTwo.windows[0].availablePercent, 10)
  const dayOne = preview({reset:minutes(24*60), remainingPercent:50, donatedPercent:29})
  assert.equal(dayOne.protectedPercent, 20)
  assert.equal(dayOne.windows[0].availablePercent, 1)
  assert.equal(preview({reset:minutes(24*60), remainingPercent:50, donatedPercent:30}).stopAt, null)
})

test('the designated reset sets the tier, each pool independently constrains work', () => {
  const short = {reset:minutes(14), remainingPercent:85, donatedPercent:1}
  const result = preview({otherWindows:[short]})
  assert.deepEqual(result.windows.map(w => w.availablePercent), [20,5])
  assert.equal(result.stopAt, minutes(4))
  assert.equal(result.nextCheckAt, short.reset)
  for (const patch of [{remainingPercent:80}, {reset:minutes(10)}, {remainingPercent:60, donatedPercent:30}]) {
    assert.equal(preview({otherWindows:[{...short, ...patch}]}).stopAt, null)
  }
  const early = preview({reset:minutes(72*60+1), otherWindows:[short]})
  assert.equal(early.stageHours, null)
  assert.equal(early.nextCheckAt, minutes(1))
  assert.equal(early.stopAt, null)
})

test('donors can choose narrower windows, a higher reserve, a lower cap or zero', () => {
  const steps = [{hours:36, protectPercent:60}, {hours:12, protectPercent:25}]
  assert.equal(preview({steps}).nextCheckAt, minutes(36*60))
  const inputs = {steps, reset:minutes(36*60), remainingPercent:75, donatedPercent:5}
  assert.equal(preview({...inputs, reservePercent:70}).windows[0].availablePercent, 5)
  assert.equal(preview({...inputs, maximumPercent:7}).windows[0].availablePercent, 2)
  assert.equal(preview({...inputs, maximumPercent:0}).stopAt, null)
  assert.equal(preview({steps, reset:minutes(12*60), maximumPercent:100}).windows[0].availablePercent, 75)
})

test('every whole-point balance at each default tier preserves the floor and cumulative ceiling', () => {
  for (const [hours, floor] of [[72,80],[48,40],[24,20]]) {
    const reset = minutes(hours*60)
    for (let remainingPercent=0; remainingPercent<=100; remainingPercent++) {
      for (let donatedPercent=0; donatedPercent<=100-remainingPercent; donatedPercent++) {
        const {windows, stopAt} = preview({reset, remainingPercent, donatedPercent})
        const points = windows[0].availablePercent
        assert.ok(points >= 0 && points <= Math.max(0, remainingPercent-floor))
        assert.ok(points <= Math.max(0, 30-donatedPercent))
        assert.equal(Boolean(stopAt), remainingPercent > floor && donatedPercent < 30)
      }
    }
  }
})

test('incomplete readings, paid overflow, stale observations and ambiguous schedules fail closed', () => {
  assert.ok(preview({observedAt:minutes(-5)}).stopAt)
  for (const key of Object.keys(weekly)) {
    const copy = {...weekly}
    delete copy[key]
    assert.throws(() => allowance(copy, now))
  }
  for (const patch of [
    {paidFallback:true}, {paidFallback:'false'}, {observedAt:minutes(-6)}, {observedAt:minutes(1)},
    {reset:minutes(0)}, {reset:minutes(-1)}, {reset:'2026-12-22T00:00'}, {reset:'2026-11-31T12:00Z'},
    {remainingPercent:110}, {donatedPercent:-1}, {remainingPercent:55.5}, {reservePercent:'60'},
    {maximumPercent:null}, {reservePercent:80, maximumPercent:25}, {maxPercent:1},
    {otherWindows:null}, {otherWindows:[{}]}, {otherWindows:[{reset:minutes(5), remainingPercent:40}]},
    {steps:[]}, {steps:[{hours:73, protectPercent:10}]},
    {steps:[{hours:48, protectPercent:40}, {hours:48, protectPercent:20}]},
    {steps:[{hours:48, protectPercent:40}, {hours:24, protectPercent:50}]},
  ]) assert.throws(() => preview(patch), Error, JSON.stringify(patch))
})
