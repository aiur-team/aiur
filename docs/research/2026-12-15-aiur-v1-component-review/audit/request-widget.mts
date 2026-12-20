// BO-15. Compare the existing V0 renderer output for two versions of one decision.
// These are fixture projections. Nothing launches a server or submits an answer.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderCommand } from '../../../../packages/aiur-commands/src/render.mjs'

const root = new URL('../../../../packages/aiur-commands/', import.meta.url)
const file = new URL('test/fixtures/command-states.json', root)
const { fixtures } = JSON.parse(readFileSync(file, 'utf8'))
let pairs = 0
let controls = 0
for (const { projection, expected_state: state } of fixtures) {
  if (state !== 'pending') continue
  const input = { ...projection, state, actions: { answer: true } }
  const options = { answerUrl: '/example/answer' }
  const before = renderCommand(input, options)
  assert.ok(Number.isInteger(input.version) && input.version > 0)
  assert.ok(before.includes('data-decision-id="' + input.decision_id + '"'))
  assert.match(before, /data-aiur-command-form/)
  assert.doesNotMatch(before, /expected_version|idempotency_key/)
  assert.equal(renderCommand({ ...input, version: input.version + 1 }, options), before)
  pairs++

  // Check we would notice a real change to text, available action or request identity.
  assert.notEqual(renderCommand({ ...input, question: 'Different question?' }, options), before)
  assert.doesNotMatch(renderCommand({ ...input, actions: { answer: false } }, options), /data-aiur-command-form/)
  assert.notEqual(renderCommand({ ...input, decision_id: 'another' }, options), before)
  controls += 3
}
assert.equal(pairs, 3)
console.log('Same markup across versions for ' + pairs + ' pairs. Passed ' + controls + ' change controls.')
