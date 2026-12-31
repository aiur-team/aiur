// Read the stored owner decisions again at the start of each local listener pass.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { deserialize } from 'node:v8'
import { home, read } from './shared.mjs'

export const pins = read(join(home, 'pins.json'))
export function original() {
  using db = new DatabaseSync(join(home, 'request.sqlite'), { readOnly: true })
  const row = db.prepare('SELECT step,payload FROM creator ORDER BY step DESC LIMIT 1').get()
  assert.equal(row.step, 3)
  return deserialize(row.payload)
}
export function requireSame(records) {
  for (const pin of [pins.primary, pins.side]) {
    const ticket = records.tracker.tickets.get(pin.ref)
    const owner = records.tracker.claims.leases.get(pin.ref)
    assert(ticket.open && !ticket.held)
    assert.equal(ticket.generation, pin.generation)
    assert.equal(ticket.revision, pin.revision)
    assert.equal(owner.generation, pin.claimGeneration)
    assert.equal(owner.holder, records.actor)
    assert(owner.expiresAtMs > 40)
    assert(records.plans.some(p => p.ticket === pin.ref && p.revision === pin.revision &&
      p.generation === pin.generation && p.actor === owner.holder))
  }
  assert.deepEqual(records.ticket, pins.ticket)
}
requireSame(original())
