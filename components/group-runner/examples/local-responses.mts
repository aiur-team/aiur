import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'

export const model = 'aiur-offline-only'

/** Three synthetic Responses API exchanges in a single turn. No tool names or values come from the wire. */
export function reply(body: { model: string, tools: { name?: string }[] }, n: number) {
  assert.equal(body.model, model)
  assert(Number.isSafeInteger(n) && n >= 1 && n <= 3)
  const tools = body.tools.map(t => t.name).sort()
  assert.deepEqual(tools.filter(name => name !== 'request_user_input'), ['run_trim', 'write_report'])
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
