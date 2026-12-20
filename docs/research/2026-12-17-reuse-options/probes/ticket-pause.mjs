// Manual, offline study. No Aiur package or project credentials required.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

const guard = readFileSync(new URL('./TicketPause.tla.ts', import.meta.url), 'utf8')
const stale = guard.replace('expected !== current', 'expected < 4 || expected > current')
const wide = stale.replace('expected: 4 | 5', 'expected: number')
const skip = stale.replace('expected: 4 | 5', 'expected: any')
const probe = '\nexport function neverResumes() { return paused }\n'
assert.equal(new Set([guard, stale, wide, skip]).size, 4)

// Every state of this fixture has a representative trace of length at most
// two. Run all one-step extensions in fresh modules. Inspect state separately
// so resetting the invariant to "true" cannot repair an incorrect guard.
async function replay(name, source) {
  const js = stripTypeScriptTypes(source + '\nexport {current, paused, accepted}\n')
  let paths = [[]]
  const states = new Set(), violations = []
  for (let depth = 0; depth <= 3; depth++) {
    for (const path of paths) {
      const model = await import('data:text/javascript,' + encodeURIComponent(js) + '#' + path.join('-'))
      for (const action of path) {
        if (action === 'pause') model.pauseAgain()
        else model.resume(action)
      }
      const {current, paused, accepted} = model
      states.add([current, paused, accepted].join('/'))
      const ok = paused || current === accepted
      assert.equal(model.onlyCurrentResume(), ok)
      if (!ok) violations.push(path)
    }
    if (depth < 3) paths = paths.flatMap(path => ['pause', 4, 5].map(next => [...path, next]))
  }
  assert(states.has('4/false/4') && states.has('5/false/5'))
  assert.equal(states.size, source === guard ? 5 : 6)
  assert.equal(violations.length, source === guard ? 0 : 7)
  assert.deepEqual(violations[0], source === guard ? undefined : ['pause', 4])
  console.log('node', name, states.size, 'states,', violations.length, 'unsafe histories out of 40')
}

for (const [name, source] of Object.entries({guard, stale, wide, skip})) await replay(name, source)

// Reproduce the tool's behavior, including two kinds of misleading success.
// An exit of zero here says the comparison matched, not that every model is safe.
if (process.argv.includes('--checker')) {
  const version = JSON.parse(readFileSync(new URL(import.meta.resolve('tla/package.json')), 'utf8')).version
  assert.equal(version, '0.0.24')
  const {compile, check} = await import('tla')
  const cases = [
    ['explicit', guard, 5, null],
    ['stale', stale, 4, 'onlyCurrentResume'],
    ['number', wide, 2, null],
    ['reachable', guard + probe, 3, 'neverResumes'],
    ['unreached', wide + probe, 2, null],
    ['partial', skip, 2, null],
  ]
  for (const [name, source, distinct, violation] of cases) {
    const model = await compile({fileName: name + '.tla.ts', source})
    const properties = [...model.config.matchAll(/^INVARIANT (\w+)/gm)].map(m => m[1])
    const targets = source.includes('neverResumes') ? ['onlyCurrentResume', 'neverResumes'] : ['onlyCurrentResume']
    assert.deepEqual(properties, targets)
    assert.match(model.config, /^CHECK_DEADLOCK FALSE$/m)
    // Diagnostic field in this pinned release, not a supported public API.
    const {called, functions} = model.exportCounts
    assert.equal(functions, targets.length + 2)
    assert.equal(called, functions - Number(name === 'partial'))
    const result = await check(model)
    assert.equal(result.failure, undefined)
    assert.equal(result.status, violation ? 'invariant-violation' : 'success')
    assert.equal(result.violation?.name ?? null, violation)
    assert.equal(result.distinctStates, distinct)
    if (!violation) assert.equal(result.queuedStates, 0)
    const gap = {partial: 'action skipped', number: 'missing domain', unreached: 'no resume reached'}
    console.log('tla', name, called + '/' + functions, distinct, 'states,', violation || result.status, gap[name] || '')
  }
}
