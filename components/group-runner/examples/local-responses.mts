import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'

export const model = 'aiur-offline-only'

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function functionName(value: unknown) {
  assert(isObject(value))
  const { type, name, description, strict, parameters, ...extra } = value
  assert(type === 'function' && typeof name === 'string' && !Object.keys(extra).length)
  assert(description === undefined || typeof description === 'string')
  assert(strict === undefined || typeof strict === 'boolean')
  assert(parameters === undefined || isObject(parameters))
  return name
}

function declaredName(value: unknown) {
  if (!isObject(value) || value.type !== 'namespace') return functionName(value)
  const { tools, description, ...identity } = value
  assert.deepEqual(identity, { type: 'namespace', name: 'message_user' })
  assert(description === undefined || typeof description === 'string')
  assert(Array.isArray(tools) && tools.length === 1)
  assert.equal(functionName(tools[0]), 'request_user_input')
  return 'request_user_input'
}

/** Check the two actions and optional question declaration. Emit only the three scripted exchanges. */
export function reply(body: { model: string, tools: unknown }, n: number) {
  assert.equal(body.model, model)
  assert(Number.isSafeInteger(n) && n >= 1 && n <= 3)
  assert(Array.isArray(body.tools) && (body.tools.length === 2 || body.tools.length === 3))
  const names = body.tools.map(declaredName).sort()
  const expected = ['run_trim', 'write_report']
  if (names.length === 3) expected.unshift('request_user_input')
  assert.deepEqual(names, expected)
  const id = 'response_' + n
  const item = n === 3 ? {
    type: 'message', id: 'msg_3', role: 'assistant', content: [{ type: 'output_text', text: 'Report written.' }],
  } : {
    type: 'function_call', id: 'fc_' + n, call_id: 'call_' + n, name: n === 1 ? 'run_trim' : 'write_report',
    arguments: n === 1 ? '{}' : JSON.stringify({ text: 'trim: failed\n' }),
  }
  return [
    { type: 'response.created', response: { id, status: 'in_progress' } },
    { type: 'response.output_item.done', item },
    { type: 'response.completed', response: { id, status: 'completed', output: [item] } },
  ].map(e => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join('')
}

/** Only loopback. Holding the first response open lets the host interrupt a real running turn. */
export async function responder(hold?: () => void) {
  const prefix = '/' + randomUUID()
  let calls = 0, rejected = 0
  const server = createServer(async (req, res) => {
    try {
      assert(req.method === 'POST' && req.url === prefix + '/v1/responses' && !req.headers.authorization)
      let body = ''
      for await (const chunk of req) {
        assert(body.length + chunk.length < 512_000)
        body += chunk
      }
      const text = reply(JSON.parse(body), ++calls)
      if (hold) {
        assert.equal(calls, 1)
        hold()
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      res.end(text)
    } catch {
      rejected++
      res.writeHead(400).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address === 'object')
  return {
    url: 'http://127.0.0.1:' + address.port + prefix + '/v1',
    async stop() {
      server.close()
      server.closeAllConnections()
      await once(server, 'close')
      assert.equal(rejected, 0, 'Unexpected fixture request')
      return calls
    },
  }
}
