import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../../../'+path, import.meta.url), 'utf8')
const root = 'docs/research/2026-12-27-v0-outcomes/'
const history = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/history/'
export function readPortInputs() {
  return {
    revision: JSON.parse(read('website/v1-source.json')).revision,
    tickets: JSON.parse(read('website/public/build/snapshot.json')).plan.tickets,
    reports: ['lifecycle', 'operations', 'landing', 'integration'].map(file => read(root+'cases/'+file+'.md')),
    owners: ['lifecycle', 'stability', 'budget', 'operator', 'landing', 'ogm', 'integration', 'structure']
      .flatMap(file => JSON.parse(read(history+file+'.json'))),
    followup: read(root+'follow-up.md'),
  }
}

const statuses = ['Replayed', 'Partial', 'Different', 'Open', 'Deferred']
const link = /\[([^\]]+)\]\(([^)]+)\)/g
const issue = /^https:\/\/github.com\/aiur-team\/aiur\/pull\/([1-9]\d*)$/
const identity = /^\[([A-Z]+-\d+)\]\(\.\.\/\.\.\/2026-12-15-aiur-v1-component-review\/implementation\/integration\/history\/([a-z]+)\.md#([a-z]+-\d+)\)<br>(.+)$/

function rows(source, start) {
  return source.split('\n').filter(row => start.test(row)).map(row => row.slice(2, -2).split(' | '))
}

function caption(text) {
  return text.replace(link, (_all, label, url) => {
    const ref = url.match(issue)
    return ref && label !== '#'+ref[1] ? label+' (#'+ref[1]+')' : label
  })
}

function later(source) {
  const updates = new Map()
  for (const [name, change, limit] of rows(source, /^\| [A-Z]+-\d+ · /)) {
    const id = name.split(' · ')[0]
    assert(!updates.has(id), 'Repeated port follow-up '+id)
    const prs = [...(change+' '+limit).matchAll(link)].flatMap(([, , url]) => {
      const ref = url.match(issue)
      return ref ? [Number(ref[1])] : []
    })
    assert(prs.length && prs.every(Number.isSafeInteger), 'Expected a public PR for '+id)
    updates.set(id, { change: caption(change), limit: caption(limit), prs })
  }
  return updates
}

/** Join a frozen replay to its V1 owner and any later local correction. A closed ticket never changes the replay. */
export function comparePort({ reports, owners, followup, tickets, revision }) {
  assert.match(revision, /^[0-9a-f]{40}$/)
  const direct = new Map(owners.map(row => [row.key, row.direct]))
  const plan = new Map(tickets.map(row => [row.id, row]))
  assert.equal(direct.size, owners.length)
  assert.equal(plan.size, tickets.length)
  const updates = later(followup)
  const checks = new Map()
  for (const [entry, status, evidence, gap] of reports.flatMap(text => rows(text, /^\| \[/))) {
    const match = entry.match(identity)
    assert(match && evidence && gap, 'Unrecognized V0 result '+entry)
    const [, id, file, anchor, title] = match
    const ticket = plan.get(direct.get(id))
    assert.equal(anchor, id.toLowerCase())
    assert(!checks.has(id) && ticket?.name && Number.isSafeInteger(ticket.n) && ticket.n > 0, 'Check V1 owner for '+id)
    const result = status.replace(/ †$/, '')
    assert(statuses.includes(result), 'Unknown V0 result '+status)
    assert.equal(updates.has(id), result === 'Different' || result === 'Open', 'Review follow-up for '+id)
    checks.set(id, {
      id, title, file, result, original: evidence.split('<br>')[0], gap,
      n: ticket.n, name: ticket.name, later: updates.get(id) ?? null,
    })
  }
  assert.equal(checks.size, direct.size)
  assert.equal(checks.size, 200, 'This is the fixed December 27 baseline')
  assert.equal(updates.size, 10, 'Check all ten known differences and open questions')
  const scenarios = [...checks.values()]
  const totals = statuses.map(result => scenarios.filter(row => row.result === result).length)
  assert.deepEqual(totals, [28,160,3,7,2], 'Keep later checks separate from the baseline')
  return { revision, scenarios, statuses, totals }
}
