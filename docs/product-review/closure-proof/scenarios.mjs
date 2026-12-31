// Build concrete public package inputs independently from the character labels.
import assert from 'node:assert/strict'

export const ticket = { scope: 'game', ref: 'controls', generation: 'g1' }
const current = { ...ticket, revision: 'r1' }
const writer = { holder: 'local', claimGeneration: '1' }
const member = { id: '8', head: 'reviewed', base: 'main-before', commit: 'controls' }
const proof = { ...current, kind: 'merged', id: 'landed', target: 'main', members: [member], children: [] }
const intent = { ...current, ...writer, key: 'finish', proof }
const use = (receipt, passed) => ({ check: 'frames', independent: true, passed, receipt })
export const code = v => v === true ? 'y' : v === false ? 'n' : v === null ? '?' : assert.fail('invalid result')
export const isLive = c => 'YRBCPOIDFUQZJVGM'.includes(c)

export function materialize(labels, time = 20, revision) {
  const steps = [], agreements = [], evidence = []
  const set = { ...ticket, version: 'current', complete: true, steps, agreements }
  for (const [i, label] of [...labels].entries()) {
    const ref = { ...ticket, outcome: 'promise-' + i, version: 1, workKey: 'job-' + i }
    const status = ({ W: 'withdrawn', X: 'replaced', S: 'unsettled' })[label] ?? 'active'
    steps.push({ ...ref, status })
    const receipt = 'receipt-' + i
    const landing = { branch: 'main', landed: label !== 'N', changes: ['controls'] }
    let end, facts
    if ('LNSWX'.includes(label)) {
      end = { kind: 'landing', branch: 'main' }
      facts = { kind: 'landing', landing }
    } else if (label === 'A') {
      end = { kind: 'answer', request: 'ship-name', revision: 1 }
      facts = { kind: 'answer', answer: { request: 'ship-name', revision: 1, receipt } }
    } else if ('KE'.includes(label)) {
      end = { kind: 'file', name: 'controls.mjs', check: 'frames' }
      facts = { kind: 'file', file: { name: 'controls.mjs', digest: 'file-1' },
        use: { ...use(receipt, label === 'K'), digest: 'file-1' } }
    } else {
      assert(isLive(label), label)
      const at = revision ?? ('RU'.includes(label) ? 2 : 1)
      const target = label === 'P' ? '/practice' : '/play'
      const cohort = 'OI'.includes(label) ? 'second' : 'first'
      const changes = label === 'C' ? ['controls', 'other'] : ['controls']
      const build = label === 'B' ? 'different' : 'current'
      const enabled = !'DI'.includes(label)
      end = { kind: 'live', branch: 'main', target, cohort, check: 'frames' }
      facts = { kind: 'live', landing, serving: { at, target, build, changes },
        exposure: { at, target, cohort, enabled },
        use: enabled && label !== 'U' ? { at, target, build, cohort, ...use(receipt, label !== 'F') } : null }
      if (label === 'V') facts.use.cohort = 'outside'
    }
    if (label !== 'G') agreements.push({ ...ref, agreedMs: 1, end })
    const reading = { ...ref, facts, observedMs: label === 'Z' ? 0 : time }
    if (label !== 'M') evidence.push(reading)
    if (label === 'Q') evidence.push(structuredClone(reading))
    if (label === 'J') evidence.push({ ...reading, observedMs: time + 1 })
  }
  return { set, evidence }
}

export function complete(close, accepted, change) {
  let writes = 0
  const state = { ...current, target: 'main', atMs: 50, accepted, conditional: true, held: false,
    unpublished: false, postLanding: 'passed', grant: { ...current, ...writer, expiresAtMs: 100, action: 'close' },
    evidence: { complete: true, closed: false, confirmedLaunch: true, attempt: 'stopped', owner: 'self',
      granted: true, ready: false, automatic: false, competingOffer: false, labels: [], steps: [], proof, children: [],
      prs: [{ ...member, state: 'merged' }] } }
  const result = close(intent, {
    read: () => state,
    transact(_, apply) {
      if (change) state.accepted = null
      apply(state, 'r2')
      if (state.receipt) writes++
    }
  })
  return { status: result.status, delivered: result.delivered, writes }
}

export function historical(mod, label, r, t, v, n) {
  const saved = materialize('Y', t, r)
  const original = mod.acceptance(ticket, saved.set, saved.evidence).steps[0].earned
  assert(original)
  const later = materialize(label, n, v)
  const result = mod.checkEarned(original, later.set, later.evidence)
  return { result, original }
}
