import test from 'node:test'
import assert from 'node:assert/strict'
import { discover, enforceModel, providerURL } from './models.mjs'

const codex = (...ids) => ids.map(id => '<ModelDetails\n  client:load\n  slug="' + id + '"\n/>').join('\n')
const claude = (...ids) => '| Claude API ID | ' + ids.map(id => '`' + id + '`').join(' | ') + ' |'
const current = codex('gpt-6-astra', 'gpt-6.10-astra', 'gpt-6.9-astra', 'gpt-7-sol')
const latest = claude('claude-fable-5-2', 'claude-opus-5-10', 'claude-haiku-5-5')

test('Astra compares numeric releases only in model detail slugs', () => {
  const noise = 'Use gpt-23-astra.\nslug="gpt-40-astra"\n/hero/gpt-20-astra.jpg\n'
  assert.equal(discover('astra', noise + current), 'gpt-6.10-astra')
  assert.equal(discover('astra', current + '\n<ModelDetails slug="gpt-7-astra" />'), 'gpt-7-astra')
  assert.equal(discover('astra', '<ModelDetails slug="gpt-7-astra" image="/gpt-40-astra.jpg" />'), 'gpt-7-astra')
})

test('Claude reads only the exact API ID row and keeps families separate', () => {
  const doc = '| Claude API alias | `claude-fable-9` |\r\n' + latest + '\n| Legacy | `claude-opus-90` |'
  assert.equal(discover('opus', doc), 'claude-opus-5-10')
  assert.equal(discover('fable', doc), 'claude-fable-5-2')
})

test('missing, malformed or contradictory current references block selection', () => {
  for (const text of [null, '', 'slug="gpt-7-astra"', codex('gpt-8-sol'), codex('gpt-6-astra','gpt-6.0-astra'),
    codex('gpt-6-astra','gpt-7-astra-latest'), current + '\n<ModelDetails slug="gpt-8-astra">',
    '<ModelDetails slug="gpt-8-astra" slug="gpt-7-astra" />', '<ModelDetails data-slug="gpt-8-astra" />'])
    assert.throws(() => discover('astra', text))
  for (const text of ['`claude-opus-7`', claude('claude-fable-6'), claude('claude-opus-latest'),
    latest + '\n' + claude('claude-opus-6'), claude('claude-opus-5-6','claude-opus-6'),
    '| Claude API ID | claude-opus-5-6 |', claude('claude-opus-4-20260301')])
    assert.throws(() => discover('opus', text))
})

test('owner policy and exact slugs are required before fetching', async () => {
  let calls = 0
  const read = () => { calls++; return current }
  for (const id of ['astra','gpt-6.10-astra-latest','gpt-6.010-astra','gpt-7-sol','claude-opus-5-10',null,{}])
    await assert.rejects(enforceModel(id, ['astra'], read))
  for (const policy of [[], null, 'astra', ['astra','haiku'], ['*']])
    await assert.rejects(enforceModel('gpt-6.10-astra', policy, read))
  assert.throws(() => providerURL('constructor'))
  assert.equal(calls, 0)
})

test('recheck the selected provider once per offer and reject superseded IDs', async () => {
  const seen = []
  const read = async url => { seen.push(url); return seen.length === 1 ? current : codex('gpt-7-astra') }
  const policy = ['astra', 'fable', 'opus']
  assert.deepEqual(await enforceModel('gpt-6.10-astra', policy, read), {family:'astra', model:'gpt-6.10-astra'})
  await assert.rejects(enforceModel('gpt-6.10-astra', policy, read), /gpt-7-astra/)
  assert.deepEqual(await enforceModel('claude-fable-5-2', policy, url => { seen.push(url); return latest }),
    {family:'fable', model:'claude-fable-5-2'})
  assert.deepEqual(seen, ['https://developers.openai.com/codex/models.md',
    'https://developers.openai.com/codex/models.md', 'https://platform.claude.com/docs/en/about-claude/models/overview.md'])
  await assert.rejects(enforceModel('claude-opus-5-9', policy, () => latest), /claude-opus-5-10/)
  await assert.rejects(enforceModel('gpt-6.10-astra', policy, () => { throw Error('private') }), /unavailable/i)
})
test('examples, hidden snippets and legacy sections cannot select a fallback', () => {
  const sample = codex('gpt-9-astra')
  const block = '```md\n' + sample + '\n```\n<!--\n' + sample + '\n-->\n'
  assert.equal(discover('astra', block + current), 'gpt-6.10-astra')
  assert.throws(() => discover('astra', '## Recommended models\n### Additional models\n' + current))
  assert.throws(() => discover('opus', '## All models\n' + latest))
  assert.throws(() => discover('astra', '<ModelDetails-example slug="gpt-6-astra" />'))
  assert.throws(() => discover('astra', '<ModelDetails note=\'old slug="gpt-9-astra" \' />'))
  assert.throws(() => discover('fable', latest.replace('claude-opus-5-10', 'claude-fable')))
})
