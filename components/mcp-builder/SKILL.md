---
name: aiur-mcp-build
description: Use the build action to choose one existing read in a host app and plan its MCP tool, including schema, scope and refusal cases.
---

# Choose a read

Use `/aiur-mcp build` when an agent needs a lookup the host already provides. Ask what the agent will do with the answer. If the direct call already serves that caller, keep using it. This is a selection worksheet. It grants no access and starts no server. Serving Aiur's own tools belongs to `/aiur-mcp serve`.

## Resolve one operation

1. Start with the caller's explicit selection and the host's trusted declarations. Match the exact owner, operation and compatible major. If nothing matches, expose nothing. If the caller selects `listScenes` and two owners offer that alias, return `ambiguous` with no binding. Require an exact owner and version. Stop on any remaining collision.
2. Leave every other operation `unselected`. A CLI export, launcher setting or SDK annotation cannot opt an operation in. If the owner, schema, handler, scope or effect is unclear, stop for the owner's contract.
3. Use the declared effect. For example, `editor.preview` saves a draft. Without owner confirmation rules, return `confirmation_required` and expose nothing. Even with rules, a write requires separate review outside this read recipe.

4. Check the client’s tool name rules before binding. If the client rejects dots, require a compatible, unambiguous name from the owner. Keep the handler identity unchanged.

## Fill in the worksheet

A level designer wants the exact scene names in project P before choosing one to open. Copy these `planBinding` fields from the editor's contract and the caller's selection. Keep a snapshot independent of later host changes.

```json
{
  "owner": "editor",
  "operation": "listScenes",
  "major": 1,
  "sourceSchema": "editor.SceneQuery.v1",
  "handler": "editor.listScenes",
  "effect": "read",
  "selected": ["editor.listScenes"],
  "sdk": "@modelcontextprotocol/server"
}
```

Return one proposed binding and the cases below.

| Field | Editor example |
| --- | --- |
| `tool` | `editor.listScenes` |
| Description | List scene names in project P to choose a scene. Requires current project membership. Leaves scenes unchanged. |
| `inputRef` | Reuse `editor.SceneQuery.v1`. It requires a nonempty string `project` and rejects extra fields. |
| `ownerCheck` | The editor checks the authenticated host principal's current membership and exact project P at handler entry. Never accept identity or grants from tool arguments. |
| Result | The direct handler returns `{"scenes":["forest","lake"]}` for this fixture. Preserve its order and domain errors. |

## Check the selection

Use the host's installed SDK in an isolated editor test. Once an approved binding exists, compare the direct lookup with this client call under the same principal. Here `context` comes from the host and `client` is its connected MCP test client.

```js
const direct = await editor.listScenes({ project: "P" }, context)
const { tools } = await client.listTools()
const reply = await client.callTool({
  name: "editor.listScenes",
  arguments: { project: "P" }
})
```

- **Member of P.** Expect exactly one listed tool and the same two scenes through both paths. The adjacent CLI-enabled `deleteScene` stays absent. Calling it returns unknown tool with zero mutations.
- **Missing project.** The SDK validates the owner's schema before dispatch. Expect invalid input and zero reads.
- **Access revoked after discovery.** Expect denial and zero scene reads, even for an already queued call.
- **Host upgraded.** Compare the live owner, operation, major, effect, scope, schema and handler binding with the trusted snapshot immediately before dispatch, even within the same major. If any changed, block the cached call before the handler runs. Require fresh selection. A familiar name cannot transfer permission.

If either path disagrees, keep the proposed tool disabled and report the differing case.
