import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const plan = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const read = file => readFileSync(plan + file, 'utf8')
const brief = id => execFileSync(process.execPath, ['--permission', '--allow-fs-read=.', 'docs/v1.mts', String(id)],
  { encoding: 'utf8', stdio: 'pipe' })

test('the offline cloud lookup distinguishes provider evidence from Aiur coverage', () => {
  const text = brief('cloud')
  assert(text.includes(read('launch/CLOUD.md').trim()))
  for (const section of ['Subscription only', 'Cloud launch', 'Who can message whom', 'Event delivery', 'Recovery', 'Coverage']) {
    assert(text.includes('## ' + section), section)
  }
  for (const name of ['Claude Code', 'Codex', 'Muse', 'OpenRouter', 'Kimi', 'DeepSeek', 'Neon']) {
    assert(text.includes(name), name)
  }
  assert.match(text, /no API key/i)
  assert.match(text, /no live (provider |agent )?(runs|tests|calls)/i)
})

test('only the relevant briefs carry a linked route fixture without authorizing a run', async () => {
  const { routeChecks } = await import('../' + plan + 'launch/route-checks.mts')
  const { linked, beforeCloud } = await import('../' + plan + 'tools/receipt.mts')
  const tickets = JSON.parse(read('graph.json')).tickets
  const byId = new Map(tickets.map(t => [t.id, t]))
  const matrix = read('launch/CLOUD.md')
  const anchors = new Set([...matrix.matchAll(/^## (.+)$/gm)].map(m => m[1].toLowerCase().replaceAll(' ', '-')))
  const affected = new Set(Object.keys(routeChecks).map(id => byId.get(id).tracker))
  for (const [i, row] of linked.entries()) {
    const previous = beforeCloud[i]
    if (affected.has(row.number)) continue
    if ([9259,9260,9261].includes(row.number)) {
      assert.deepEqual({ ...row, body: previous.body }, previous)
      assert(row.body.startsWith(previous.body + '\n\n[TUI comes last]'))
      assert(row.body.endsWith('Ordinary V1 activation rules apply.'))
      assert.doesNotMatch(row.body, /Deferred indefinitely/)
    } else {
      assert.deepEqual(row, previous)
    }
  }
  for (const [id, [anchor, check]] of Object.entries(routeChecks)) {
    const { component, tracker } = byId.get(id)
    assert(anchors.has(anchor), id + ' missing matrix section')
    const spec = read('components/' + component + '.md').split('### ' + id + '\n')[1].split('\n### ')[0]
    const link = 'launch/CLOUD.md#' + anchor
    const index = linked.findIndex(row => row.number === tracker)
    const { body, ...current } = linked[index]
    const { body: previous, ...prior } = beforeCloud[index]
    assert.deepEqual(current, prior)
    assert(body.includes('Parked for research') && body.includes(previous), id + ' prior scope')
    for (const view of [spec, body]) {
      assert(view.includes(link) && view.includes(check), id + ' route fixture')
    }
  }
  for (const owner of ['01','09','16','17','18','19','20','24','25','26','49','50','54','77']) {
    assert(Object.keys(routeChecks).some(id => id.startsWith('V1-' + owner + '-')), owner)
  }
  assert.match(brief(9136), /Cloud fixture/)
  assert.doesNotMatch(brief(9065), /Cloud fixture/)
})

test('time and authority survive reconnects in the relevant handoffs', () => {
  assert.match(brief(9062), /remaining time on entry and resume/)
  assert.match(brief(9063), /empty lookup precedes a delayed start/)
  assert.match(brief(9134), /without sending input or starting a worker/)
  for (const id of [9095, 9157]) assert.match(brief(id), /CLOUD.md#published-work/)
  assert.match(brief(9093), /Expiry cannot prove a worker stopped/)
})
