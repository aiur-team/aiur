// Share the current proposal without changing the recovered research or publishing its notes.
import assert from 'node:assert/strict'

export function presentation(ticket, review, settings) {
  const { id, component, title, category, icon, outcome, example, assessment } = ticket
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
  return { name: title, area: category, icon, level: review.level, ...fields, settings: { options, example: configuration } }
}
