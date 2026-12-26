import { constants, open, opendir, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

class Refusal extends Error {}
function requireEvidence(ok, message = 'Could not verify this session. Use a fresh local session with one model.') {
  if (!ok) throw new Refusal(message)
}

// Only enumerate a Claude project directory or the three Codex date levels.
async function locate(root, codex, id) {
  const levels = codex ? [/^\d{4}$/, /^\d{2}$/, /^\d{2}$/] : [/^.+$/]
  const name = codex ? new RegExp('^rollout-.+-' + id + '\\.jsonl$') : null
  let match, count = 0
  async function scan(dir, depth) {
    for await (const entry of await opendir(dir)) {
      requireEvidence(++count <= 50000, 'Too many session entries. Use a smaller, dedicated local profile.')
      const next = join(dir, entry.name)
      if (depth < levels.length) {
        if (entry.isDirectory() && levels[depth].test(entry.name)) await scan(next, depth + 1)
      } else if (name ? name.test(entry.name) : entry.name === id + '.jsonl') {
        requireEvidence(!match && entry.isFile(), 'Ambiguous or unsafe session file. Use one regular local transcript.')
        match = next
      }
    }
  }
  requireEvidence(isAbsolute(root) && await realpath(root) === root)
  await scan(root, 0)
  requireEvidence(match && await realpath(match) === match, 'No matching local session file. Start a native session and retry.')
  return match
}
async function records(file, codex, id) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await handle.stat()
    requireEvidence(info.isFile() && info.nlink === 1 && info.size > 0)
    async function read(start, size) {
      const bytes = Buffer.alloc(size)
      requireEvidence((await handle.read(bytes, 0, size, start)).bytesRead === size)
      return bytes.toString('utf8')
    }
    const start = Math.max(0, info.size - 1024 * 1024)
    const tail = (await read(start, info.size - start)).split('\n')
    if (start) tail.shift() // Ignore the possibly partial record at the cut.
    if (codex) {
      const first = start ? (await read(0, 256 * 1024)).split('\n', 1)[0] : tail.shift()
      const { type, payload: p } = JSON.parse(first)
      requireEvidence(type === 'session_meta' && p.id === id && (p.session_id ?? id) === id &&
        ['cli', 'vscode'].includes(p.source) && p.model_provider === 'openai' &&
        !p.parent_thread_id && !p.agent_nickname && !p.agent_role, 'Use a primary, local OpenAI Codex session.')
    }
    const after = await handle.stat()
    requireEvidence(info.size === after.size && info.ctimeMs === after.ctimeMs, 'Session changed during the check. Retry.')
    return tail
  } finally { await handle.close() }
}
const overrides = [
  /^ANTHROPIC_.*(?:API_KEY|AUTH_TOKEN|BASE_URL|MODEL|CUSTOM_HEADERS)$/i,
  /^(?:OPENAI|CODEX)_(?:API_KEY|API_BASE|BASE_URL|MODEL|MODEL_PROVIDER|AUTH_TOKEN|PROVIDER)$/i,
  /^CLAUDE_CODE_(?:OAUTH_TOKEN.*|USE_(?:BEDROCK|VERTEX|MANTLE|FOUNDRY|ANTHROPIC_.*)|PROVIDER_MANAGED_BY_HOST|REMOTE.*)$/i,
  /^(?:CODEX|CLAUDE_CODE)_(?:SUBAGENT.*|AGENT_ID|AGENT_NAME|TEAM_NAME|PARENT_.*)$/i
]

/**
 * Identify the local client and recent model from a single primary session.
 * @returns Private session evidence only. Check subscription access and billing separately.
 */
export async function session(env = process.env, now = Date.now()) {
  const codex = !!env.CODEX_THREAD_ID
  const sessionId = env.CODEX_THREAD_ID || env.CLAUDE_CODE_SESSION_ID
  requireEvidence(codex !== !!env.CLAUDE_CODE_SESSION_ID && typeof sessionId === 'string' &&
    /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(sessionId), 'Run inside exactly one local Codex or Claude Code session.')
  requireEvidence(!Object.keys(env).some(key => overrides.some(pattern => pattern.test(key))), 'Use a primary local session without API, model or provider overrides.')
  try {
    const base = codex ? env.CODEX_HOME : env.CLAUDE_CONFIG_DIR
    const root = join(base ?? join(env.HOME ?? env.USERPROFILE, codex ? '.codex' : '.claude'), codex ? 'sessions' : 'projects')
    const file = await locate(root, codex, sessionId)
    let model, observed = -Infinity
    for (const line of await records(file, codex, sessionId)) {
      if (!line.trim()) continue
      const row = JSON.parse(line)
      requireEvidence(typeof row.type === 'string' && row.type !== 'session_meta' &&
        (row.sessionId ?? sessionId) === sessionId && (row.session_id ?? sessionId) === sessionId &&
        !row.isSidechain && !row.agentId && !row.agent_id && !row.parent_thread_id)
      if (codex && row.payload?.type === 'model_reroute') model = undefined
      if (row.type !== (codex ? 'turn_context' : 'assistant')) continue
      const next = codex ? row.payload?.model : row.message?.model
      requireEvidence(codex ? (row.payload?.session_id ?? sessionId) === sessionId :
        row.sessionId === sessionId && (row.message?.role ?? 'assistant') === 'assistant')
      const at = Date.parse(row.timestamp)
      requireEvidence(typeof row.timestamp === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(row.timestamp) &&
        (at > observed || (at === observed && next === model)))
      model = next
      observed = at
    }
    const format = codex ? /^gpt-\d+(?:\.\d+)?(?:-[a-z0-9]+)*$/ : /^claude-[a-z]+-\d+(?:-\d+)*$/
    requireEvidence(typeof model === 'string' && model.length <= 80 && format.test(model), 'No exact local model ID. Check your model and retry.')
    requireEvidence(observed <= now && now - observed <= 15 * 60000, 'Session model evidence is stale or future-dated. Retry in a current session.')
    return { provider: codex ? 'codex' : 'claude', model, sessionId }
  } catch (error) {
    throw error instanceof Refusal ? error : new Refusal('Cannot read valid local session evidence. Check the current session and retry.')
  }
}
