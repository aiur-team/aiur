# Run direct and MCP calls

Start with the host’s direct read. If an MCP client also needs it, compare the exact tool list, decoded results and effects. These tests use Node 24.22, `@modelcontextprotocol/client` and `@modelcontextprotocol/server` 2.6.0. Both transports stay in memory. All accounts, projects and data are synthetic.

## Editor alone

Use the editor’s test directory with the two SDK packages and Zod 4.6.7. Copy the TypeScript block from [Bind the handler](../references/sdk-binding.md) into `binding.mts`. For the second fixture, add `'missing_project'` to the local `Answer` error union. Keep the scope check.

The first editor denies access outside P. The second conceals other projects as missing without looking them up. It has an empty P and no Q. An empty result must stay distinct from a missing project.

Save as `editor.test.mjs` and run `node --test editor.test.mjs`.

```js
import assert from 'node:assert/strict'
import test from 'node:test'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { bindScenes } from './binding.mts'

for (const policy of ['deny', 'conceal']) test(policy, async t => {
  const masked = policy === 'conceal'
  const schema = z.strictObject({ project: z.string().min(1) })
  const context = { principal: 'Ada' }
  const projects = new Map([['P', masked ? [] : ['forest', 'lake']]])
  const before = structuredClone(projects)
  let member = true, starts = 0, reads = 0, writes = 0
  const editor = {
    async listScenes({ project }, caller) {
      starts++
      if (!member || caller.principal !== 'Ada') return { error: 'denied' }
      if (project !== 'P') return { error: masked ? 'missing_project' : 'denied' }
      reads++
      return { scenes: [...projects.get(project)] }
    },
    deleteScene() { writes++; projects.get('P').pop() },
  }
  const entry = {
    owner: 'editor', operation: 'listScenes', major: 1, effect: 'read', scope: 'P',
    sourceSchema: 'editor.SceneQuery.v1', schema, handler: editor.listScenes,
  }
  const server = new McpServer({ name: 'editor', version: '1' })
  bindScenes(server, { current: () => entry, context: async () => context }, entry)
  const client = new Client({ name: 'designer', version: '1' })
  const [left, right] = InMemoryTransport.createLinkedPair()
  t.after(async () => { await client.close(); await server.close() })
  await server.connect(right)
  await client.connect(left)
  const name = 'editor.listScenes'
  assert.deepEqual((await client.listTools()).tools.map(x => x.name), [name])

  async function compare(project, expected) {
    const input = { project }
    const direct = await editor.listScenes(schema.parse(input), context)
    assert.deepEqual(direct, expected)
    const reply = await client.callTool({ name, arguments: input })
    assert.equal(Boolean(reply.isError), 'error' in expected)
    assert.deepEqual(JSON.parse(reply.content[0].text), direct)
    if (!reply.isError) assert.deepEqual(reply.structuredContent, direct)
  }

  await compare('P', { scenes: masked ? [] : ['forest', 'lake'] })
  for (const tool of ['deleteScene', 'editor.deleteScene']) {
    await assert.rejects(client.callTool({ name: tool, arguments: { project: 'P' } }), { code: -32602 })
  }
  assert.equal(schema.safeParse({}).success, false)
  assert.equal((await client.callTool({ name, arguments: {} })).isError, true)
  assert.equal(starts, 2)
  await compare('Q', { error: masked ? 'missing_project' : 'denied' })
  member = false
  await compare('P', { error: 'denied' })
  assert.deepEqual([starts, reads, writes], [6, 2, 0])
  assert.equal(projects.has('Q'), false)
  assert.deepEqual(projects, before)
})
```

Expect only `editor.listScenes`, with forest before lake in the first fixture. On this SDK an unknown tool rejects with protocol code `-32602`. Missing input fails validation before the handler. Revoked membership fails inside the handler before a scene read. Each fixture reads scenes twice and changes nothing.

## Separate Aiur consumer

In a second directory use the same SDK with the installed `@aiur/mcp-server`, `@aiur/group-quota` and `@aiur/shared-contracts` packages from one build. The existing Aiur adapter accepts a linked transport in place of the terminal. Only the authenticated host supplies account A, project P and the current grant.

Save as `quota.test.mjs` and run `node --test quota.test.mjs`.

```js
import assert from 'node:assert/strict'
import test from 'node:test'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { Server } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { connectStdio } from '@aiur/mcp-server/stdio'
import { validateOperation } from '@aiur/shared-contracts/declaration'
import { quota } from '@aiur/group-quota/windows'

test('scoped read', async t => {
  const name = 'quota.windows'
  const account = { provider: 'demo', alias: 'work', accountRef: 'A' }
  const windows = [{ kind: 'weekly', observedMs: 90, resetMs: 200, usedPercent: 35 }]
  const snapshot = { ...account, windows }
  const before = structuredClone(snapshot)
  let granted = true, reads = 0
  const input = {
    ...account, nowMs: 100, maxAgeMs: 60, required: ['weekly'],
    get snapshot() { reads++; return snapshot },
  }
  function read(_, scope) {
    const allowed = granted && scope.account === 'A' && scope.project === 'P'
    return quota.windows(input, allowed ? [{ ...account, permission: 'quota:read' }] : [])
  }
  const tool = {
    declaration: {
      owner: 'group-quota', operation: name, major: 1, effect: 'read',
      inputSchema: { type: 'object', additionalProperties: false },
      resultSchema: { type: 'object' }, errorCodes: ['forbidden'],
      examples: [{ input: {}, error: 'forbidden' }],
    },
    description: 'Read weekly quota', accepts: args => !Object.keys(args).length, load: () => read,
  }
  const scope = { account: 'A', project: 'P' }
  const [left, transport] = InMemoryTransport.createLinkedPair()
  const service = connectStdio({
    Server, serveStdio, transport, validateOperation, tools: () => [() => tool],
    context: () => ({ ...scope, grants: granted ? [{ id: name, major: 1 }] : [] }),
  })
  assert.ok(service)
  const client = new Client({ name: 'planner', version: '1' })
  t.after(async () => { await client.close(); await service.close() })
  await client.connect(left)
  const names = async () => (await client.listTools()).tools.map(x => x.name)
  assert.deepEqual(await names(), [name])
  assert.equal(reads, 0)
  const direct = read({}, scope)
  assert.equal(direct.remaining_percent, 65)
  const call = () => client.callTool({ name, arguments: {} })
  const reply = await call()
  assert.ok(!reply.isError)
  assert.deepEqual(JSON.parse(reply.content[0].text), direct)
  assert.deepEqual(reply.structuredContent, direct)
  const forged = await client.callTool({ name, arguments: { project: 'Q' } })
  assert.equal(forged.isError, true)
  assert.equal(forged.content[0].text, 'invalid_input')
  granted = false
  assert.equal(read({}, scope), 'forbidden')
  assert.deepEqual(await names(), [])
  const refused = await call()
  assert.equal(refused.isError, true)
  assert.equal(refused.content[0].text, 'denied')
  assert.equal(reads, 2)
  assert.deepEqual(snapshot, before)
})
```

Both paths must report 65% remaining. After revocation the direct read returns `forbidden`. The tool disappears and a cached call returns `denied` without a third snapshot read.

Finally, copy only `binding.mts` and `editor.test.mjs` to an isolated editor with the SDK and Zod but no Aiur packages. Rerun the editor test unchanged. If either comparison fails, disable the affected binding and keep the direct call.
