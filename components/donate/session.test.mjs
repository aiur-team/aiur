import test from 'node:test'
import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { session } from './session.mjs'

const id = '019a4f2e-6c1d-7b30-a9e4-5f8d2c1b0a77'
const now = Date.parse('2026-12-21T23:00:00Z')
const timestamp = new Date(now).toISOString()
const earlier = new Date(now - 5000).toISOString()
const meta = { type: 'session_meta', payload: { id, source: 'cli', model_provider: 'openai' } }
const turn = { timestamp, type: 'turn_context', payload: { model: 'gpt-6-astra' } }
const reply = { timestamp, sessionId: id, isSidechain: false, type: 'assistant',
  message: { role: 'assistant', model: 'claude-fable-5-2', content: 'private' } }

async function fixture(t, claude = false) {
  const root = await mkdtemp(join(realpathSync(tmpdir()), '.session-fixture-'))
  t.after(() => rm(root, {recursive:true, force:true}))
  const dir = claude ? join(root, 'projects', '-local') : join(root, 'sessions', '2026', '12', '21')
  const name = claude ? id + '.jsonl' : 'rollout-2026-12-21T20-00-00-' + id + '.jsonl'
  const env = claude ? { CLAUDE_CODE_SESSION_ID:id, CLAUDE_CONFIG_DIR:root } : { CODEX_THREAD_ID:id, CODEX_HOME:root }
  const file = join(dir, name)
  await mkdir(dir, {recursive:true})
  const save = (...rows) => writeFile(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n')
  return {env, root, dir, file, name, save}
}

test('Codex binds the header and reads the newest bounded tail without returning content', async t => {
  const {env, dir, save} = await fixture(t)
  await writeFile(join(dir, 'rollout-unknown.jsonl'), 'private')
  await save(meta, {...turn, timestamp:earlier, payload:{model:'gpt-5.3-codex'}},
    {type:'response_item', payload:'x'.repeat(1_200_000)}, turn, {type:'event_msg', model:'fake'})
  assert.deepEqual(await session(env, now), {provider:'codex', model:'gpt-6-astra', sessionId:id})
  await save(meta, turn, {type:'response_item', payload:'x'.repeat(1_200_000)})
  await assert.rejects(session(env, now), /model ID/)
})

test('Claude uses the latest main assistant message, ignoring typed claims', async t => {
  const {env, save} = await fixture(t, true)
  const fake = {type:'user', message:{model:'claude-opus-8'}}
  await save({...reply, timestamp:earlier, message:{model:'claude-opus-5-6'}}, reply, fake)
  assert.deepEqual(await session(env, now), {provider:'claude', model:reply.message.model, sessionId:id})
  for (const invalid of [{sessionId:'other'}, {agentId:'child'}, {isSidechain:true}, {message:{model:'opus'}},
    {message:{model:'gpt-6-astra'}}, {timestamp:'yesterday'}, {message:{role:'user', model:'claude-fable-5-2'}}]) {
    await save({...reply, ...invalid})
    await assert.rejects(session(env, now))
  }
})

test('ambiguous or fake session IDs and provider overrides are refused before use', async t => {
  const {env, save} = await fixture(t)
  await save(meta, turn)
  for (const invalid of [{}, {...env,CODEX_THREAD_ID:'../../private'}, {...env,CLAUDE_CODE_SESSION_ID:id},
    ...['ANTHROPIC_API_KEY','CLAUDE_CODE_OAUTH_TOKEN','CLAUDE_CODE_USE_BEDROCK','OPENAI_BASE_URL',
      'CODEX_API_KEY','CODEX_MODEL','CLAUDE_CODE_AGENT_ID'].map(key => ({...env,[key]:'private'}))]) {
    await assert.rejects(session(invalid, now), e => !e.message.includes('private'))
  }
})

test('Codex refuses mismatches, children, model changes without evidence and stale turns', async t => {
  const {env, save} = await fixture(t)
  for (const patch of [{id:'other'}, {source:{subagent:{}}}, {parent_thread_id:id}, {model_provider:'local'}]) {
    await save({...meta, payload:{...meta.payload, ...patch}}, turn)
    await assert.rejects(session(env, now))
  }
  for (const last of [meta, {...turn,payload:{model:'gpt-5'}}, {type:'event_msg',payload:{type:'model_reroute'}}]) {
    await save(meta, turn, last)
    await assert.rejects(session(env, now))
  }
  await save(meta, turn, {type:'event_msg',timestamp:new Date(now+16*60000).toISOString()})
  for (const time of [now + 16*60000, now - 1]) await assert.rejects(session(env, time), /stale/)
})

test('missing, malformed, duplicate, linked and non-file transcripts expose no private data', async t => {
  const {env, root, file, name, save} = await fixture(t, true)
  const denied = () => assert.rejects(session(env, now), e => !e.message.includes('private') && !e.message.includes(id))
  await denied()
  await writeFile(file,'{"private')
  await denied()
  await save(reply)
  const other = join(root, 'projects', 'other')
  await mkdir(other)
  await writeFile(join(other,name), JSON.stringify(reply))
  await denied()
  await rm(join(other,name))
  const target = join(root,'private')
  await writeFile(target,JSON.stringify(reply))
  await rm(file)
  await symlink(target, file)
  await denied()
  await rm(file)
  await link(target, file)
  await denied()
  await rm(file)
  await mkdir(file)
  await denied()
})
