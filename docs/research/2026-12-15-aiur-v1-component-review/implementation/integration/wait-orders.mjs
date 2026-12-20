// Finite research model, no live tracker or worker. One producer stays ready after opening.
// Enumerate orders, compare recovery strategies and challenge the handoff decisions.
import assert from 'node:assert/strict'

function insert(items, event) {
  return Array.from({length: items.length + 1}, (_, n) =>
    [...items.slice(0, n), event, ...items.slice(n)])
}

const schedules = insert(['read', 'subscribe', 'park', 'recheck'], 'open')
  .flatMap(order => [order, ...insert(order, 'restart')])
  .flatMap(order => [false, true].map(drop => ({order, drop})))

function trial({order, drop}, strategy, sweep = true) {
  let ready = false, live = false, saved = false, continued = false
  // The worker first finishes independent work. Only the integration is waiting.
  // A restart after parking restores a listener and the saved condition.
  // Before parking, the setup can continue with its most recent observation.
  function observe() {
    if (ready) continued = true
  }
  for (const event of order) {
    if (continued) break
    switch (event) {
      case 'read': observe(); break
      case 'subscribe': live = true; break
      case 'park': saved = true; break
      case 'recheck': if (strategy !== 'live') observe(); break
      case 'open':
        ready = true
        if (strategy !== 'sweep' && live && saved && !drop) observe()
        break
      case 'restart':
        live = saved
        if (saved && strategy === 'recover') observe()
        break
    }
  }
  // One eventual complete project sweep, including waits that lost their live subscription.
  if (sweep && !continued && saved && ['recover','sweep'].includes(strategy)) observe()
  return continued
}

assert.equal(schedules.length, 70)
const results = {}
for (const strategy of ['live', 'reread', 'recover', 'sweep']) {
  const stranded = schedules.filter(s => !trial(s, strategy))
  results[strategy] = [false, true].map(drop => stranded.filter(s => s.drop === drop).length)
  console.log(strategy, 'stranded with delivery / 35, with lost notification / 35', results[strategy])
}
assert.deepEqual(results, {live:[16,28], reread:[1,7], recover:[0,0], sweep:[0,0]})
for (const strategy of ['sweep', 'recover']) {
  const pending = schedules.filter(s => !trial(s, strategy, false))
  console.log(strategy, 'pending before final sweep', pending.length, 'of', schedules.length)
  assert(pending.length > 0) // The sweep assumption changes the result.
}
const race = {order: ['read', 'subscribe', 'open', 'park', 'recheck'], drop: false}
assert(!trial(race, 'live') && trial(race, 'reread'))
const missed = {order: ['read', 'subscribe', 'park', 'recheck', 'open'], drop: true}
assert(!trial(missed, 'reread') && trial(missed, 'recover'))

// A signal asks for a new read. It cannot grant work directly. Check all facts at admission.
const good = {
  active: true, sameWait: true, authorized: true, complete: true, producer: true,
  readyHead: true, artifact: true, otherNeeds: true, holdsClear: true, priorStopped: true,
  budget: true, capacity: true, currentClaim: true
}
function permits(facts, step) {
  return facts.active && facts.sameWait && facts.authorized && facts.complete && facts.producer &&
    facts.otherNeeds && facts.holdsClear && facts.priorStopped &&
    facts.budget && facts.capacity && facts.currentClaim &&
    ((step === 'inspect' && facts.readyHead) || (step === 'wire' && facts.readyHead && facts.artifact) ||
     (step === 'deliver' && facts.artifact && facts.landed && facts.playable))
}
assert(permits(good, 'inspect') && permits(good, 'wire'))
assert(!permits(good, 'deliver'))
assert(permits({...good, readyHead:false, landed:true, playable:true}, 'deliver'))
assert(!permits({...good, landed:true}, 'deliver'))
assert(!permits({...good, playable:true}, 'deliver'))
assert(permits({...good, artifact:false}, 'inspect'))
for (const key of Object.keys(good)) assert(!permits({...good, [key]:false}, 'wire'), key)

// Compare two contenders. Reads precede writes within a worker. A stale preview
// can only commit if the destination does not compare the current state.
const pairs = ['aAbB','abAB','abBA','bBaA','baBA','baAB']
function admit(order, atomic, change) {
  const preview = new Set()
  let admitted = 0, now = good
  for (const [step, ch] of [...order].entries()) {
    if (change && step === 2) now = {...good, [change]:false}
    if (ch === ch.toLowerCase()) {
      if (admitted === 0 && permits(now, 'wire')) preview.add(ch)
    } else if (preview.has(ch.toLowerCase())) {
      if (!atomic || (admitted === 0 && permits(now, 'wire'))) admitted++
    }
  }
  return admitted
}
const duplicates = pairs.filter(x => admit(x, false) > 1)
assert.equal(duplicates.length, 4)
for (const order of pairs) assert.equal(admit(order, true), 1)
for (const cause of Object.keys(good)) {
  assert.equal(admit('abAB', false, cause), 2)
  assert.equal(admit('abAB', true, cause), 0)
}
console.log('duplicate admissions out of 6 orders, earlier read / atomic', duplicates.length, 0)
console.log('changes after both previews that invalidate wiring', Object.keys(good).length)

// A premature check cannot spend the one future right to continue.
const changing = [{...good, readyHead:false}, {...good, holdsClear:false}, good, good]
assert.equal(changing.findIndex(s => permits(s, 'wire')), 2)
assert.equal(changing.slice(0,1).findIndex(s => permits(s, 'wire')), -1)
console.log('a draft and a hold still allow the third observation to be considered')
