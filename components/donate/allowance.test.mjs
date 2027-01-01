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
  for (const key of Object.keys(weekly)) {
    const copy = {...weekly}
    delete copy[key]
    assert.throws(() => allowance(copy, now))
  }
  for (const patch of [
    {paidFallback:true}, {paidFallback:'false'}, {observedAt:minutes(-5)}, {observedAt:minutes(-6)}, {observedAt:minutes(1)},
    {reset:minutes(0)}, {reset:minutes(-1)}, {reset:'2026-12-22T00:00'}, {reset:'2026-11-31T12:00Z'},
    {remainingPercent:110}, {donatedPercent:-1}, {remainingPercent:55.5}, {reservePercent:'60'},
    {maximumPercent:null}, {reservePercent:80, maximumPercent:25}, {maxPercent:1},
    {otherWindows:null}, {otherWindows:[{}]}, {otherWindows:[{reset:minutes(5), remainingPercent:40}]},
    {steps:[]}, ...[0, -1, 1.2, '72', Infinity, Number.MAX_SAFE_INTEGER].map(hours => ({
      steps:[{hours, protectPercent:10}]
    })),
    {steps:[{hours:48, protectPercent:40}, {hours:48, protectPercent:20}]},
    {steps:[{hours:48, protectPercent:40}, {hours:24, protectPercent:50}]},
  ]) assert.throws(() => preview(patch), Error, JSON.stringify(patch))
})

test('an opt-in early start keeps the same allowance across a week of work', () => {
  const steps = [{hours:168, protectPercent:60}, {hours:24, protectPercent:20}]
  const reset = minutes(168*60)
  assert.equal(preview({ reset }).stopAt, null)
  const early = preview({ reset:minutes(168*60+1), steps })
  assert.equal(early.stopAt, null)
  assert.equal(early.nextCheckAt, minutes(1))
  for (let day=0; day<7; day++) {
    const now = Date.parse(minutes(day*24*60))
    const result = allowance({...weekly, steps, reset, observedAt:new Date(now).toISOString(),
      maximumPercent:35, remainingPercent:100-day*5, donatedPercent:day*5}, now)
    assert.equal(result.stageHours, day===6 ? 24 : 168)
    assert.equal(result.windows[0].availablePercent, 35-day*5)
    assert.equal(Date.parse(result.stopAt), now+15*60000)
  }
  const spent = preview({reset, steps, donatedPercent:30})
  assert.equal(spent.stopAt, null)
  const anotherPool = preview({reset, steps,
    otherWindows:[{reset:minutes(60), remainingPercent:60, donatedPercent:0}]})
  assert.equal(anotherPool.stopAt, null)
})

test('custom tiers support a longer billing cycle without changing the defaults', () => {
  const reset = minutes(30*24*60)
  const plan = {reset, steps:[{hours:31*24, protectPercent:50}], maximumPercent:45}
  assert.equal(preview(plan).windows[0].availablePercent, 45)
  assert.equal(preview({reset}).stageHours, null)
  assert.equal(preview().stageHours, 72)
  assert.throws(()=>preview({...plan,paidFallback:true}))
  assert.equal(preview({...plan,maximumPercent:0}).stopAt,null)
})

test('each window is fresh by its own time, for less than five minutes', () => {
  const at = ms => new Date(now+ms).toISOString()
  const short = {reset:minutes(120), remainingPercent:90, donatedPercent:0}
  const reset = minutes(16*60), pair = (week,other) => preview({reset, observedAt:at(-week), otherWindows:[{...short, ...other}]})
  const stale = /^Error: Refresh every provider reading\./
  const fresh = pair(60_000,{observedAt:at(-1000)})
  assert.deepEqual([fresh.windows.map(w=>w.availablePercent),fresh.stopAt],[[30,30],minutes(15)])
  // Only the short reading ages. The weekly one is new, so its time cannot stand in.
  assert.deepEqual(pair(0,{observedAt:at(-299_999)}),pair(0,{observedAt:at(0)}))
  for (const age of [300_000,300_001,-1]) assert.throws(() => pair(0,{observedAt:at(-age)}),stale,String(age))
  // Only the weekly reading ages. A new short one does not renew it.
  assert.deepEqual(pair(299_999,{observedAt:at(0)}),pair(0,{observedAt:at(0)}))
  for (const age of [300_000,300_001,-1]) assert.throws(() => pair(age,{observedAt:at(0)}),stale,String(age))
  // A window without a time shares the common one. A later window counts like the first.
  assert.ok(pair(299_999,{}).stopAt)
  const two = third => preview({reset, otherWindows:[{...short, observedAt:at(0)}, {...short, observedAt:third}]})
  assert.ok(two(at(-299_999)).stopAt)
  assert.throws(() => two(at(-300_000)),stale)
  // A given time must be a time. It never falls back to the common one.
  for (const observedAt of [undefined,null,'',0,'yesterday','2026-12-21','2026-12-21T00:00','2026-11-31T00:00Z'])
    assert.throws(() => pair(0,{observedAt}),/valid UTC time/,String(observedAt))
  // A misspelled name is refused too. Otherwise an old window would pass under the common time.
  assert.throws(() => pair(0,{observed_at:at(-600_000)}),/Unexpected allowance fields/)
  // A reset that has come ends the reading. One that is still ahead only ends the session.
  for (const patch of [{reset:at(0)},{reset:at(-1)}]) assert.throws(() => pair(0,{observedAt:at(0),...patch}),stale)
  assert.equal(pair(0,{observedAt:at(0),reset:at(1)}).stopAt,null)
  for (const clock of [NaN,now+0.5,-1]) assert.throws(() => allowance({...weekly,reset},clock),stale)
})
