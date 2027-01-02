import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants, readFileSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { model } from './local-responses.mts'
import { existingSetup, privateProfile, TrialHold, type Subscription } from './supervised.mts'

/** The operator's approved App Server: an absolute, resolved path to the native program and its SHA-256. */
export type Client = { path?: string, sha256?: string }

// ELF and 64-bit Mach-O. A script or launcher could fetch or start something else.
const native = ['7f454c46', 'cffaedfe']

/** Call before every start. It reads the file and never runs it. The host must keep the file unchanged until the start. */
export function approvedClient({ path, sha256 }: Client) {
  try {
    assert(sha256 && /^[a-f0-9]{64}$/.test(sha256))
    // A pipe or device could block a read, so only a regular file is opened.
    assert(path && path === realpathSync(path) && statSync(path).isFile())
    accessSync(path, constants.X_OK)
    const bytes = readFileSync(path)
    assert(native.includes(bytes.toString('hex', 0, 4)))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256)
    return path
  } catch { throw new TrialHold('approved native Codex executable required') }
}

type Turn = { id: string, status: string }
type Event = { threadId: string, turn: Turn }
type Handler = {
  started(event: Event): void
  completed(event: Event): void
  use(params: unknown): string
}
type Pending = { resolve(value: unknown): void, reject(error: Error): void }

function fixtureFlags(url: string) {
  assert(/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]+\/v1$/.test(url))
  return [
    'model_providers.fixture={name="Aiur Offline",base_url="' + url +
      '",wire_api="responses",requires_openai_auth=false,request_max_retries=0,stream_max_retries=0}',
    'model_provider="fixture"', 'model="' + model + '"',
  ]
}

function flags(target: string | Subscription) {
  return [
    ...(typeof target === 'string' ? fixtureFlags(target) : [
      'model_provider="openai"', 'forced_login_method="chatgpt"', 'mcp_servers={}',
      'features.memories=false', 'features.skill_mcp_dependency_install=false', 'project_doc_max_bytes=0',
    ]),
    'web_search="disabled"',
    'analytics.enabled=false', 'check_for_update_on_startup=false',
    ...['shell_tool', 'view_image', 'goals', 'apps', 'plugins', 'unified_exec', 'multi_agent', 'multi_agent_v2', 'hooks']
      .map(key => 'features.' + key + '=false'),
  ].flatMap(value => ['-c', value])
}

/** Arm at dispatch, before either the start acknowledgement or a provider request. */
export function guardTurn(deadlineMs: number, interrupt: () => Promise<void>, stop: () => void, clock = Date.now) {
  let timer: NodeJS.Timeout, pending: Promise<void> | undefined
  const cancel = () => pending ??= interrupt()
  function expire() {
    // Give the matched turn time to acknowledge and finish. Unknown turns stop the isolated writer.
    timer = setTimeout(stop, 3_000)
    void cancel().catch(() => { clearTimeout(timer); stop() })
  }
  const remaining = deadlineMs - clock()
  if (remaining > 0) timer = setTimeout(expire, remaining)
  else expire()
  return { cancel, disarm: () => clearTimeout(timer), get requested() { return pending } }
}

/** The host uses a new process for every read. Only the writer gets tool handlers. */
export async function connection(root: string, target: string | Subscription, client: Client, handler?: Handler) {
  const program = approvedClient(client)
  const profile = typeof target === 'string' ? join(root, 'profile') :
    target.approval ? existingSetup(target.profile) : privateProfile(target.profile)
  const env = { HOME: root, PATH: process.env.PATH, CODEX_HOME: profile, TMPDIR: root }
  const child = spawn(program, ['app-server', '--listen', 'stdio://', ...flags(target)],
    { cwd: join(root, 'work'), env, stdio: ['pipe', 'pipe', 'ignore'] })
  let serial = 0, failed = false, stopped = false
  const pending = new Map<number, Pending>()
  // Connecting has its own limit. A slow start must not shorten the turn and its clean exit, which fit in the second one.
  let limit = setTimeout(fail, 40_000)
  const closed = new Promise<number | null>(resolve => {
    child.once('close', code => {
      stopped = true
      clearTimeout(limit)
      process.off('SIGTERM', ended)
      if (pending.size) fail()
      resolve(code)
    })
  })
  function fail() {
    if (failed) return
    failed = true
    clearTimeout(limit)
    for (const promise of pending.values()) promise.reject(Error('Incomplete local RPC'))
    pending.clear()
    if (!stopped) child.kill('SIGKILL')
  }
  // The caller's own time limit ends this process. Never leave a running client behind.
  function ended() {
    fail()
    process.exit(143)
  }
  process.once('SIGTERM', ended)
  child.on('error', fail)
  child.stdin.on('error', fail)
  const lines = createInterface({ input: child.stdout })
  function send(message: object) {
    assert(!failed && !stopped && child.stdin.writable)
    child.stdin.write(JSON.stringify(message) + '\n')
  }
  function call(method: string, params: object | null): Promise<unknown> {
    const result = Promise.withResolvers<unknown>()
    send({ method, params, id: ++serial })
    pending.set(serial, result)
    return result.promise
  }
  lines.on('line', line => {
    if (failed) return
    try {
      const { method, id, params, result, error } = JSON.parse(line)
      if (!method) {
        const answer = pending.get(id)
        assert(answer && !error && result != null)
        pending.delete(id)
        answer.resolve(result)
      } else if (id != null) {
        assert(handler && method === 'item/tool/call' && params.namespace == null && params.callId)
        const { threadId, turnId, tool, arguments: args } = params
        const text = handler.use({ threadId, turnId, tool, arguments: args })
        send({ id, result: { success: true, contentItems: [{ type: 'inputText', text }] } })
      } else if (method === 'turn/started' || method === 'turn/completed') {
        assert(handler)
        if (method === 'turn/started') handler.started(params)
        else handler.completed(params)
      } else if (method === 'error') fail()
    } catch { fail() }
  })
  async function close() {
    if (!stopped) child.stdin.end()
    const grace = setTimeout(fail, 3000)
    const code = await closed
    clearTimeout(grace)
    assert(!failed && code === 0, 'App Server did not shut down cleanly')
    return { exit: code, finishedMs: Date.now() }
  }
  try {
    await call('initialize', { clientInfo: { name: 'aiur_runner_example', version: '0.0.1' },
      capabilities: { experimentalApi: true } })
    send({ method: 'initialized' })
    clearTimeout(limit)
    limit = setTimeout(fail, 40_000)
    return { call, close, closed, stop: fail }
  } catch {
    fail()
    await closed
    throw Error('Could not initialize App Server')
  }
}

/** Require a new, durable thread on the requested provider with no attached execution environment. */
export async function newThread(server: Awaited<ReturnType<typeof connection>>, cwd: string, selected?: string, existing = false) {
  const provider = selected ? 'openai' : 'fixture'
  const requested = selected ?? model
  const dynamicTools = ['run_trim', 'write_report'].map((name, i) => ({
    name, description: i ? 'Write report.txt with the exact test result and a final LF.' : 'Run the fixed trim.test.mjs once.', type: 'function',
    inputSchema: { type: 'object', properties: i ? { text: { type: 'string' } } : {},
      required: i ? ['text'] : [], additionalProperties: false },
  }))
  const opened = await server.call('thread/start', {
    model: requested, modelProvider: provider, historyMode: 'legacy',
    ephemeral: false, allowProviderModelFallback: false, environments: [], cwd, approvalPolicy: 'never',
    sandbox: 'read-only', dynamicTools,
    ...(selected && { developerInstructions: 'Only call run_trim once, then write_report once with its output and one LF. Finish immediately.' }) }) as {
      model: string, modelProvider: string, approvalPolicy: string, sandbox: unknown, instructionSources?: unknown
      thread: { model: string, modelProvider: string, cwd: string, id: string, sessionId: string, historyMode: string,
        ephemeral: boolean, environments: unknown[], turns: unknown[] }
    }
  const { thread } = opened
  assert.deepEqual(opened.sandbox, { type: 'readOnly', networkAccess: false })
  assert.equal(opened.approvalPolicy, 'never')
  assert(opened.model === requested && opened.modelProvider === provider)
  assert(thread.model === requested && thread.modelProvider === provider && thread.cwd === cwd)
  assert(thread.historyMode === 'legacy' && thread.ephemeral === false && thread.id && thread.sessionId)
  assert.deepEqual(thread.environments, [])
  assert.deepEqual(thread.turns, [])
  // An existing setup can have its own instruction files. The server names the ones that it loaded.
  if (existing) assert.deepEqual(opened.instructionSources, [])
  return { threadId: thread.id, sessionId: thread.sessionId, cwd, modelProvider: provider }
}
