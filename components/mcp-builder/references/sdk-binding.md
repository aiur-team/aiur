# Bind the handler

Use the [selected editor read](../SKILL.md) with the host's existing server. This TypeScript example targets `@modelcontextprotocol/server` 2.6.0. It starts no listener. Use a client that accepts the exact tool name.

Pass the trusted, explicitly selected entry to `bindScenes` once. Pass null if selection is absent or ambiguous. The host owns these guarantees.

- `current()` returns the unique live entry for this selection, or null if it disappears or loses selection. Keep schema and bound handler references stable. Replace them when their contracts change. Never mutate a schema in place.
- `editor.SceneQuery.v1` is the host's strict schema. It requires a nonempty project string and rejects extra fields. The SDK passes its parsed value to the callback.
- `context(request)` authenticates the current caller through the host. The bound `editor.listScenes` itself checks current membership and the exact requested project at entry before reading. Never take authority from arguments, a listing or the read-only hint.

```ts
import {
  McpServer, type CallToolResult, type ServerContext, type StandardSchemaWithJSON,
} from '@modelcontextprotocol/server'

type Query = { project: string }
type Context = { principal: string }
type Answer = { scenes: string[] } | { error: 'denied' | 'invalid_input' }
type Entry = {
  owner: string, operation: string, major: number, effect: string, scope: string
  sourceSchema: string, schema: StandardSchemaWithJSON<Query>
  handler: (query: Query, context: Context) => Promise<Answer>
}
type Editor = {
  current(): Entry | null
  context(request: ServerContext): Promise<Context | null>
}

function failure(error: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error }) }] }
}

export function bindScenes(server: McpServer, editor: Editor, selected: Entry | null) {
  if (!selected) return
  const pin = Object.freeze({ ...selected })
  if (pin.owner !== 'editor' || pin.operation !== 'listScenes' || pin.major !== 1 ||
      pin.effect !== 'read' || pin.scope !== 'P' || pin.sourceSchema !== 'editor.SceneQuery.v1') return

  function unchanged() {
    const live = editor.current()
    return live && live.owner === pin.owner && live.operation === pin.operation &&
      live.major === pin.major && live.effect === pin.effect && live.scope === pin.scope &&
      live.sourceSchema === pin.sourceSchema && live.schema === pin.schema && live.handler === pin.handler
  }

  if (!unchanged()) return
  let retired = false
  const tool = server.registerTool('editor.listScenes', {
    description: 'List scene names in project P for a current member. Leaves scenes unchanged.',
    inputSchema: pin.schema,
    annotations: { readOnlyHint: true },
  }, async (query, request): Promise<CallToolResult> => {
    try {
      const context = await editor.context(request)
      if (retired) return failure('stale_selection')
      if (!unchanged()) {
        retired = true
        tool.remove()
        return failure('stale_selection')
      }
      if (!context) return failure('denied')
      const result = await pin.handler(query, context)
      if ('error' in result) return failure(result.error)
      const value = { scenes: result.scenes }
      return { structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] }
    } catch {
      return failure('unavailable')
    }
  })
}
```

## Check the boundary

Compare decoded values with the existing direct call. Use isolated synthetic projects. Count handler starts, scene reads and mutations separately.

| Input or event | Expected result |
| --- | --- |
| Member requests P | Only `editor.listScenes` is listed. Decode `{"scenes":["forest","lake"]}` in direct order. |
| Missing project or an injected principal | SDK validation returns `isError`, equivalent to the direct `invalid_input`. Zero handler starts. Compare the error category without depending on SDK message text. |
| P is the default and the caller sends Q | The owner receives Q unchanged. Return `denied` with zero reads. Never substitute P. |
| Membership revoked after listing | The owner denies the queued call. Expect `isError` with `{"error":"denied"}` and no scenes. |
| Adjacent CLI write `editor.deleteScene` | Absent from discovery. The client rejects the unknown tool with protocol error `-32602` on this version. Zero mutations. |

Pause authentication after listing and replace the entry with major 2, effect `write`, under the same name. Resume. Expect `stale_selection`, zero handler starts and removal from the tool list. Repeat with only the handler, scope or schema changed. Restoring the old read leaves it unlisted until fresh explicit selection and registration. A write needs the owner's separate confirmation rules and stays outside this example.
