# Models API

`GET /api/v1/models` returns configured routes and current dispatch and usage state. It requires the client-token read scope and sends `Cache-Control: no-store`.

The response has `observed_at`, `account_selection`, and `routes`. Routes list `agent.priority` first, then unique `agent.routing` routes by complexity. Each route gives its position, backend, model, effort, configured accounts, source, dispatch status, and usage windows.

Windows include `name`, `used_percent`, `reset_at`, and `freshness`; missing values are `null`, never zero. Provider meters require a signed-in dashboard session, so token-only clients see unknown usage. Dispatch reports missing credentials, capacity holds, and provider limits. Per-ticket model labels and complexity routing can override these global choices.

## Agent conversation settings

`GET /api/v1/agent-conversations/:conversation_id/settings` reads the next-turn route. `backend`, `model`, and `effort` each contain `value` and `source`; the source is `default`, `routing`, or `override`. `allowed_efforts` lists the selected model's supported values, and `effort_override` is the saved override or `null`.

The endpoint resolves ticket labels, current routing, dispatch selection, and a running session. An unavailable route or model catalogue returns 503 instead of guessing. The route can change between a read and the next dispatch. `effort_support` is `available`, `unsupported`, or `unavailable`.

Before a worker workspace exists, Codex settings are previewed from the daemon's project directory and selected account. Workspace-specific provider configuration can change the result when the worker starts. Muse reports an unknown startup effort as `null` when it cannot observe that value.

When the backend chooses its own model or effort and Aiur cannot observe the choice, that value is `null` with source `default`. No effort values are offered for an unknown model. Shared host credentials identify the host, so the host must authorize its users before using a credential or handing out a grant.

`PUT /api/v1/agent-conversations/:conversation_id/settings` accepts `{"effort":"high"}` or `{"effort":null}`. It returns 204 after saving. The value applies from the next turn onward until changed or cleared. Values not advertised for the selected backend and model return 422. Clearing works even when the provider catalogue is unavailable.

When the backend or model changes, Aiur revalidates the saved effort. If it is unsupported, reads return 409 `route_changed` and the worker refuses the turn until the override is cleared or replaced. Codex and Muse support per-turn changes; transports without verifiable per-turn support return no selectable values.

An operator can issue a 24-hour grant for a conversation with supervisor authentication at `POST /api/v1/agent-conversations/:conversation_id/settings/grants`. The response contains `token` and `expires_in`. The grant is a bearer credential limited to that project and conversation. Keep it private.

A client token or an out-of-scope grant receives 404. Revoking or rotating the supervisor credential invalidates its issued grants. Responses use `Cache-Control: no-store`.

Reads and writes require the conversation grant. Writes also require the `X-Aiur-Request: 1` header and an allowed `Origin`. A grant cannot access other APIs. Send requests to the same project and daemon that created the conversation.
