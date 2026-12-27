import assert from 'node:assert/strict'
import test from 'node:test'
import { readOrder } from '@aiur/group-build-order/readOrder'
import { analyzeOrder } from '@aiur/group-build-order/analyzeOrder'
import { decide } from '@aiur/group-tickets/decide'
import { place } from '@aiur/group-scheduler/place'
import { rankWork } from '@aiur/group-scheduler/service'
import { rankHosts } from '@aiur/group-scheduler/targets'

const revision = 'plan-1', atMs = 100
const evidence = {
  complete: true, closed: false, confirmedLaunch: false, owner: 'free', attempt: 'none',
  granted: true, competingOffer: false, ready: true, automatic: true, labels: [],
  children: [], proof: null, steps: [], prs: [],
}
const ticket = (ref, details) => decide({
  ref, revision: 'ticket-1', generation: '1', scope: 'demo', atMs, evidence: { ...evidence, ...details },
})
const option = (gateway, boot) => ({ gateway, binding: { host: gateway, instance: 'local', boot }, optionId: 'worker' })
const fixture = option('lab', 'first'), portable = option('desk', 'desk-1')
const host = target => ({
  ...target, sampleId: 'sample', budget: target.gateway, slots: 1, observedMs: 90,
  validUntilMs: 110, capabilities: target.gateway === 'lab' ? ['fixture'] : ['cpu'],
})

function next(analysis, route, sample, attempt = 'none') {
  function task(work, order, capability, grant, state) {
    const prerequisites = analysis.holds.filter(h => h.ticket === work).map(h => ({ id: h.on, delivered: false }))
    const advice = ticket(work, { steps: [{ id: 'build', prerequisiteCoverage: 'complete', prerequisites }], attempt: state })
    return {
      work, order, initiative: 'demo', urgency: 1, eligible: advice.action === 'start' && advice.eligible,
      requires: [capability], routes: [{ ...grant, fit: 'yes', funded: true }],
    }
  }
  const tasks = [task('integration', 0, 'fixture', route, attempt), task('docs', 1, 'cpu', portable, 'none')]
  return place({
    revision, atMs, tasks, offers: [host(portable), sample],
    rankWork: group => rankWork(group, { initiatives: { demo: { weight: 1, slotMs: '0', occupied: 0 } } }),
    rankHosts: (task, hosts) => rankHosts(task, hosts, { atMs }),
  })
}

test('integration waits for delivery evidence and a fresh grant after a host restart', () => {
  const plan = readOrder({
    revision, tickets: ['library', 'integration', 'docs'].map(id => ({ id })), gates: [],
    edges: [{ kind: 'depends_on', from: 'integration', to: 'library' }],
  })
  assert.equal(plan.ok, true)
  function analyze(proof) {
    const { delivered } = ticket('library', { closed: true, ...proof })
    const result = analyzeOrder(plan.value, { revision, checks: delivered === true ? ['library'] : [], gates: [] })
    assert.equal(result.ok, true)
    return result
  }

  const merged = { proof: 'merged', prs: [{ id: 'pr', head: 'h', base: 'main', state: 'merged' }] }
  assert.equal(next(analyze({}), fixture, host(fixture)).work, 'docs')
  assert.equal(next(analyze({ ...merged, children: [null] }), fixture, host(fixture)).work, 'docs')
  const ready = analyze(merged)
  assert.equal(next(ready, fixture, host(fixture)).work, 'integration')
  assert.equal(next(ready, fixture, { ...host(fixture), validUntilMs: atMs }).work, 'docs')

  // A fresh observation after reboot still needs a new grant and a known attempt.
  const replacement = option('lab', 'second')
  assert.equal(next(ready, fixture, host(replacement)).work, 'docs')
  assert.equal(next(ready, replacement, host(replacement), 'unknown').work, 'docs')
  const choice = next(ready, replacement, host(replacement))
  assert.equal(choice.work, 'integration')
  assert.deepEqual(choice.binding, replacement.binding)
})
