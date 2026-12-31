// Parameterize ONLY the generated local test hosts. Installed package files are untouched.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pins, original, requireSame } from './identity.mjs'

const { primary, side } = pins
for (const { ref, generation, revision, claimGeneration } of [primary, side]) {
  assert.match(ref, /^T[0-9]+$/)
  assert.match(generation, /^g[0-9]+$/)
  assert.match(revision, /^r[0-9]+$/)
  assert.match(claimGeneration, /^[0-9]+$/)
}
assert.notEqual(primary.ref, side.ref)
assert.notEqual(primary.generation, side.generation)
assert.equal(primary.claimGeneration, side.claimGeneration)

for (const pin of [primary, side]) {
  const stale = original()
  stale.tracker.tickets.get(pin.ref).generation += '-new'
  assert.throws(() => requireSame(stale), { name: 'AssertionError' })
  const held = original()
  held.tracker.tickets.get(pin.ref).held = true
  assert.throws(() => requireSame(held), { name: 'AssertionError' })
}

for (const name of ['project', 'review-local', 'publish-joined', 'check', 'listen', 'landing', 'audit']) {
  const file = name + '.mjs'
  let text = readFileSync(file, 'utf8')
  function replace(before, after, count = 1) {
    assert.equal(text.split(before).length - 1, count, name + ' expected ' + before)
    text = text.replaceAll(before, after)
  }
  if (name === 'project') {
    text = "import './identity.mjs'\n" + text
    replace("  side.writer.ref=side.ticket.ref='43'", [
      "  side.writer.ref=side.ticket.ref='43'",
      "  side.writer.generation=side.ticket.generation='" + side.generation + "'",
      "  side.ticket.revision='" + side.revision + "'"
    ].join('\n'))
  }
  if (name === 'review-local' || name === 'publish-joined') {
    replace("generation: 'one'", "generation: '" + primary.generation + "'")
    replace("claimGeneration: '5'", "claimGeneration: '" + primary.claimGeneration + "'")
  }
  if (name === 'review-local') {
    replace("...project, revision: '1'", "...project, revision: '" + primary.revision + "'")
    replace('ref: state.ticket.ref,', 'ref: state.ticket.ref, generation: state.ticket.generation,', 2)
  }
  if (name === 'listen') {
    replace("'eligible-'+ref,round),ref,pull}", "'eligible-'+ref,round),ref,pull,generation:ticket.generation}")
  }
  // The local review fixtures have literal tracker references and view keys.
  // Leave numbers in deadlines, child exit codes and control sequences alone.
  text = text.replaceAll("'42'", "'" + primary.ref + "'").replaceAll("'43'", "'" + side.ref + "'")
    .replaceAll('view/42', 'view/' + primary.ref).replaceAll('view/43', 'view/' + side.ref)
    .replaceAll('local-42', 'local-' + primary.ref).replaceAll('review-42', 'review-' + primary.ref)
    .replaceAll('entry-42', 'entry-' + primary.ref)
  writeFileSync(file, text)
}
