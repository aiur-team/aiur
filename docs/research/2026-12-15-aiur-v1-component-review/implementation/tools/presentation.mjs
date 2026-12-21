// Share the current proposal without changing the recovered research or publishing its notes.
import assert from 'node:assert/strict'
import { plannedProviders } from './providers.mjs'

// The plan and inventory retain the names used to file issues. Only current views use these labels.
const reviewedNames = new Map([
  ['BO-06', 'Branch Health'],
  ['BO-10', 'PR Check'],
  ['BO-17', 'Repo Events'],
  ['BO-24', 'Model Registry'],
  ['BO-58', 'Build UI'],
  ['BO-60', 'Chat'],
  ['BO-74', 'Voice Adapters']
])

// Keep the device proposals in the research plan until the owner explicitly requests each client.
export function isDeferred(id) {
  return id === 'BO-70' || id === 'BO-71'
}

export function displayName(ticket) {
  return reviewedNames.get(ticket.id) ?? ticket.title ?? ticket.name
}

export function presentation(ticket, review, settings) {
  const { id, component, category, icon, outcome, example, assessment } = ticket
  const title = displayName(ticket)
  assert.equal(review.id, id)
  const fields = { summary: outcome, example, judgment: assessment.agent, operation: assessment.code, settings }
  for (const [key, value] of Object.entries(review.presentation ?? {})) {
    assert(Object.hasOwn(fields, key), id + ' unknown presentation field ' + key)
    fields[key] = value
  }
  const { options, example: configuration } = fields.settings
  assert(Array.isArray(options), id)
  for (const value of [title, category, icon, fields.summary, fields.example, fields.judgment,
    fields.operation, ...options, configuration]) {
    assert(typeof value === 'string' && value.trim(), id + ' empty public text')
    assert.doesNotMatch(value, /[<>\r\n]|https?:|chatgpt\.|\/Users\/|\/workspace\/|Open Game Maker|\bOGM\b/i, id)
  }
  assert.match(component, /^[a-z][a-z0-9-]+$/)
  const providers = plannedProviders(id)
  return { name: title, area: category, icon, level: review.level, ...fields, ...(providers && {providers}), settings: { options, example: configuration } }
}
