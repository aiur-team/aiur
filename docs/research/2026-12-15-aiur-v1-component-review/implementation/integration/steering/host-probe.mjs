// V0 research only. In-memory host adapters and the checked-out package entry points.
// No browser, tracker, provider, game engine or remote services.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

async function entry(name) {
  const root = new URL('../../../../../../packages/aiur-' + name + '/', import.meta.url)
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
  assert.equal(pkg.name, '@aiur/' + name)
  console.log(pkg.name, pkg.version)
  return import(new URL(pkg.exports['.'].default, root))
}
const { renderCommand } = await entry('commands')
const { ComposerController, ThreadController } = await entry('conversation')

// The two products happen to use the same ticket number, decision ID and position.
// Hosts supply product language and the result of a judgment, never a new API.
const scenarios = [
  { repo: 'studio/garden', question: 'Where should the map go?', choices: ['Left', 'Right'], submit: 'Choose layout', pick: 0 },
  { repo: 'press/daily', question: 'Which headline leads?', choices: ['Analysis', 'Interview'], submit: 'Choose story', pick: 1 },
]
const decision = 'choice-7'
function projection(host, pick = host.pick) {
  const options = host.choices.map((label, id) => ({ id: String(id), label }))
  return {
    state: 'pending', decision_id: decision, version: 2, reason: null, question: host.question,
    ticket: { identifier: '42', title: host.repo, url: null }, blocking: false, options,
    recommendation: { option_id: String(pick), label: options[pick].label },
    actions: { answer: true, revise: false, enrich: false, escalate: false },
    free_response: { allowed: false, required: false }, answer: null, conflict: null, media: [],
  }
}

function cardChecks(host, other) {
  const options = { labels: { submit: host.submit }, answerUrl: '/' + host.repo + '/answer' }
  const card = projection(host)
  const html = renderCommand(card, options)
  assert.ok(html.includes(host.submit) && html.includes(host.question))
  assert.ok(html.includes('action="' + options.answerUrl + '"'))
  assert.ok(!html.includes(other.question) && !html.includes(other.submit))
  assert.ok(html.includes('value="' + host.pick + '" checked'))
  const changed = renderCommand(projection(host, 1 - host.pick), options)
  assert.ok(changed.includes('value="' + (1 - host.pick) + '" checked'))
  assert.doesNotMatch(changed, /data-blocking=/)
  const preview = renderCommand({ ...card, actions: { ...card.actions, answer: false } }, options)
  assert.doesNotMatch(preview, /<form/)
  const required = renderCommand({ ...card, blocking: true }, options)
  assert.match(required, / data-blocking="true"/)
  assert.equal(required.replace(' data-blocking="true"', ''), html)
}

function threadFixture(host) {
  const messages = [], answers = []
  const thread = new ThreadController({
    read: async () => ({
      entries: [{ pos: 1, kind: 'command', text: host.question, decision_id: decision }], next_after: 1,
    }),
    send: async message => {
      messages.push(message)
      return { request_id: 1, status: 'queued' }
    },
    answer: async choice => { answers.push(choice) },
  })
  const composer = new ComposerController()
  composer.onSend = (text, attachments) => thread.send(text, attachments)
  return { thread, composer, messages, answers }
}

const [game, paper] = scenarios.map(threadFixture)
for (const [i, host] of scenarios.entries()) {
  cardChecks(host, scenarios[1 - i])
  const { thread } = [game, paper][i]
  assert.equal(await thread.load(), true)
  assert.deepEqual(thread.state.entries.map(e => e.text), [host.question])
}
game.composer.adapters = { dictation: { start: async () => ({ stop: async () => 'approved', setMuted() {} }) } }
await game.composer.startDictation()
paper.composer.value = 'approved'
assert.deepEqual(await Promise.all([game.composer.send(), paper.composer.send()]), [true, true])
for (const { messages, answers } of [game, paper]) {
  assert.deepEqual(messages.map(m => m.text), ['approved'])
  assert.deepEqual(answers, [])
}
assert.equal(await game.thread.answer(decision, 'Right'), true)
assert.deepEqual(game.answers, [{ command_id: decision, answer: 'Right' }])
assert.deepEqual(paper.answers, [])
assert.equal(paper.thread.state.answeredCommands, undefined)
assert.equal(await paper.thread.answer(decision, 'Analysis'), true)
assert.deepEqual(paper.answers, [{ command_id: decision, answer: 'Analysis' }])
assert.deepEqual(game.thread.state.answeredCommands, [decision])
assert.deepEqual(paper.thread.state.answeredCommands, [decision])
console.log('2 hosts, 2 chat messages, 0 implicit answers, 2 explicit answer callbacks')
console.log('2 recommendation changes, 2 read-only controls, 2 wait changes visible only in a data attribute')

// Contrast direct rejection with nesting the thread callback under the composer.
// Assert the observed V0 behavior so a later fix prompts a fresh measurement.
for (const outcome of ['rejected', 'outcome_unknown']) {
  const requests = []
  const send = async message => {
    requests.push(message.client_request_id)
    if (outcome === 'rejected') throw new Error('fixture declined')
    return { request_id: 2, status: outcome }
  }
  const thread = new ThreadController({ read: async () => ({ entries: [] }), send })
  const composer = new ComposerController()
  const draft = 'Keep this suggestion'
  let result
  composer.onSend = async text => {
    result = await thread.send(text)
    return result
  }
  composer.value = draft
  assert.equal(await composer.send(), true)
  assert.equal(composer.value, '')
  assert.equal(result, outcome === 'outcome_unknown')
  if (result) assert.equal(thread.state.receipt.status, outcome)
  else assert.equal(thread.state.error.action, 'send')
  composer.value = draft
  assert.equal(await composer.send(), true)
  assert.equal(requests.length, 2)
  assert.ok(requests[0])
  assert.equal(requests[1], requests[0])
  composer.value = 'Replace this suggestion'
  assert.equal(await composer.send(), true)
  assert.equal(requests.length, 3)
  assert.ok(requests[2])
  assert.notEqual(requests[2], requests[0])
  console.log(outcome, 'thread returned', result, 'draft cleared, same retry key, new key on edit')
}
const direct = new ComposerController()
direct.onSend = async () => { throw new Error('fixture declined') }
direct.value = 'Keep this suggestion'
assert.equal(await direct.send(), false)
assert.equal(direct.value, 'Keep this suggestion')
console.log('Direct rejection preserved draft')
