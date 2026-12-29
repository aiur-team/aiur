import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { model } from './local-responses.mts'

type Turn = { id: string, status: string }
type Event = { threadId: string, turn: Turn }
type Handler = {
  started(event: Event): void
  completed(event: Event): void
  use(params: unknown): string
}
type Pending = { resolve(value: unknown): void, reject(error: Error): void }

function flags(url: string) {
  assert(/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]+\/v1$/.test(url))
  return [
    'model_providers.fixture={name="Aiur Offline",base_url="' + url +
      '",wire_api="responses",requires_openai_auth=false,request_max_retries=0,stream_max_retries=0}',
    'model_provider="fixture"', 'model="' + model + '"', 'web_search="disabled"',
    'analytics.enabled=false', 'check_for_update_on_startup=false',
    ...['shell_tool', 'view_image', 'goals', 'apps', 'plugins', 'unified_exec', 'multi_agent', 'multi_agent_v2', 'hooks']
      .map(key => 'features.' + key + '=false'),
  ].flatMap(value => ['-c', value])
}

/** Arm at dispatch, before either the start acknowledgement or a provider request. */
export function guardTurn(deadlineMs: number, interrupt: () => Promise<void>, stop: () => void) {
  let timer: NodeJS.Timeout, pending: Promise<void> | undefined
  const cancel = () => pending ??= interrupt()
  function expire() {
    const remaining = deadlineMs - Date.now()
    if (remaining > 0) {
      timer = setTimeout(expire, remaining)
      return
    }
    // Give the matched turn time to acknowledge and finish. Unknown turns stop the isolated writer.
    timer = setTimeout(stop, 3_000)
    void cancel().catch(() => { clearTimeout(timer); stop() })
  }
  expire()
  return { cancel, disarm: () => clearTimeout(timer), get requested() { return pending } }
}

/** The host uses a new process for every read. Only the writer gets tool handlers. */
export async function connection(root: string, url: string, handler?: Handler) {
  const env = { HOME: root, PATH: process.env.PATH, CODEX_HOME: join(root, 'profile'), TMPDIR: root }
  const child = spawn('codex', ['app-server', '--listen', 'stdio://', ...flags(url)],
    { cwd: join(root, 'work'), env, timeout: 40_000, killSignal: 'SIGKILL', stdio: ['pipe', 'pipe', 'ignore'] })
  let serial = 0, failed = false, stopped = false
  const pending = new Map<number, Pending>()
  const closed = new Promise<number | null>(resolve => {
    child.once('close', code => {
      stopped = true
      if (pending.size) fail()
      resolve(code)
    })
  })
  function fail() {
    if (failed) return
    failed = true
    for (const promise of pending.values()) promise.reject(Error('Incomplete local RPC'))
    pending.clear()
    if (!stopped) child.kill('SIGKILL')
  }
  child.on('error', fail)
  child.stdin.on('error', fail)
  const lines = createInterface({ input: child.stdout })
  function send(message: object) {
    assert(!failed && !stopped && child.stdin.writable)
    child.stdin.write(JSON.stringify(message) + '\n')
  }
  function call(method: string, params: object): Promise<unknown> {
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
    await call('initialize', { clientInfo: { name: 'aiur_offline_example', version: '0.0.1' },
      capabilities: { experimentalApi: true } })
    send({ method: 'initialized' })
    return { call, close, closed, stop: fail }
  } catch {
    fail()
    await closed
    throw Error('Could not initialize the offline host')
  }
}

/** Require a new, durable thread on the synthetic provider with no attached execution environment. */
export async function newThread(server: Awaited<ReturnType<typeof connection>>, cwd: string) {
  const dynamicTools = ['run_trim', 'write_report'].map((name, i) => ({
    name, description: 'Local fixture only.', type: 'function',
    inputSchema: { type: 'object', properties: i ? { text: { type: 'string' } } : {},
      required: i ? ['text'] : [], additionalProperties: false },
  }))
  const opened = await server.call('thread/start', { model, modelProvider: 'fixture', historyMode: 'legacy',
    ephemeral: false, allowProviderModelFallback: false, environments: [], cwd, approvalPolicy: 'never',
    sandbox: 'read-only', dynamicTools }) as {
      model: string, modelProvider: string, approvalPolicy: string, sandbox: unknown,
      thread: { model: string, modelProvider: string, cwd: string, id: string, sessionId: string, historyMode: string,
        ephemeral: boolean, environments: unknown[], turns: unknown[] }
    }
  const { thread } = opened
  assert.deepEqual(opened.sandbox, { type: 'readOnly', networkAccess: false })
  assert.equal(opened.approvalPolicy, 'never')
  assert(opened.model === model && opened.modelProvider === 'fixture')
  assert(thread.model === model && thread.modelProvider === 'fixture' && thread.cwd === cwd)
  assert(thread.historyMode === 'legacy' && thread.ephemeral === false && thread.id && thread.sessionId)
  assert.deepEqual(thread.environments, [])
  assert.deepEqual(thread.turns, [])
  return { threadId: thread.id, sessionId: thread.sessionId, cwd, modelProvider: 'fixture' }
}
