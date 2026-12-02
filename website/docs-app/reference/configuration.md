# Configuration reference

Choose a topic below. Existing section links lead to the same reference content.

- [Changing config on a running daemon](#changing-config-on-a-running-daemon)
- [Daemon configuration](./configuration-daemon)
- [Tracker and polling configuration](./configuration-tracker)
- [Integration configuration](./configuration-integrations)
- [Agent configuration](./configuration-agent)
- [Merge and human review policy](./merge-policy)
- [Build Order configuration](./configuration-build-order)
- [Voice configuration](./configuration-voice)
- [Configuration notes](./configuration-notes)

## Environment variables

[Read this section](./configuration-daemon#environment-variables).
Environment variables are declared once in `Aiur.Env.Schema`, which validates them at startup and generates `.env.example` (`mix aiur.env.example` from `src/`; CI rejects drift).

- **Layering.** Shell exports win, then `./.env`, then `~/.aiur/.env`: the launcher reads the repository file first and each file fills only unset names, so the home file only fills the gaps. A blank value such as the `GITHUB_TOKEN=` placeholder `aiur init` writes is not a setting and shadows nothing. GitHub credentials (`GITHUB_TOKEN` and the `GITHUB_APP_*` set) resolve as one group: when `./.env` sets any of them, every GitHub credential in `~/.aiur/.env` is ignored, so a machine-wide App never outranks the token a repository configured for itself. When the home value loses either way, the daemon logs a startup warning naming the variable (never its value).
- **Hosted environment-only mode.** Set `AIUR_SECRETS_FROM_ENV=1` on the daemon to skip both dotenv files. Startup and `aiur status` report missing tracker credentials, remote-dashboard credentials and allowlist, webhook secrets, non-persistent-state signing keys, and keys required by configured provider routes together by variable name; secret values are never included. Set `AIUR_STATE_PERSISTENT=1` only when the state directory survives daemon restarts; otherwise `AIUR_SECRET_KEY_BASE` is required. `AIUR_STATE_DIR` defaults to `~/.aiur`; hosted deployments should point it at persistent storage for secrets, budgets, logs, repository state and caches. The CLI cookie and launch metadata use `AIUR_BG_STATE_DIR` on the same volume. Hosted/container GitHub auth defaults to the App; set `AIUR_GITHUB_ALLOW_PAT=1` to explicitly allow `GITHUB_TOKEN` as the fallback.
- **Required vs optional.** Tracker configuration is required. Local GitHub startup accepts `GITHUB_TOKEN`, a `gh` keyring login via `gh auth login`, or the complete GitHub App set — `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, and one of `GITHUB_APP_PRIVATE_KEY_PATH` / `GITHUB_APP_PRIVATE_KEY`. Hosted/container GitHub startup requires the App unless `AIUR_GITHUB_ALLOW_PAT=1` explicitly opts into `GITHUB_TOKEN`; the keyring is not a hosted fallback. Other integrations — webhooks, Linear, voice, dashboard, Supervisor Decision API, provider keys — are optional; absence disables the feature and is reported once at startup, never a boot failure.
- **Hosted environment-only mode.** Set `AIUR_SECRETS_FROM_ENV=1` on the daemon to skip both dotenv files. Startup and `aiur status` report missing tracker credentials, remote-dashboard credentials and allowlist, webhook secrets, non-persistent-state signing keys, and keys required by configured provider routes together by variable name; secret values are never included. Set `AIUR_STATE_PERSISTENT=1` only when the state directory survives daemon restarts; otherwise `AIUR_SECRET_KEY_BASE` is required.
- **Required vs optional.** The only configuration that aborts a boot is the GitHub credential (`GITHUB_TOKEN`, a `gh` keyring login via `gh auth login`, or the complete GitHub App set — `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, and one of `GITHUB_APP_PRIVATE_KEY_PATH` / `GITHUB_APP_PRIVATE_KEY`) and the tracker configuration. Every integration — GitHub App auth, webhooks, Linear, voice, dashboard, Supervisor Decision API, provider keys — is optional; absence disables the feature and is reported once at startup, never a boot failure.
- **All-or-nothing credential groups.** A partially configured group (one dashboard credential without the other, or some but not all GitHub App credentials) fails at startup naming the missing members; a fully absent group is a supported setup.
- **Type validation.** Values that fail their declared type (for example `AIUR_OPENCODE_BRIDGE_PORT=banana`) abort the boot naming the variable and what was expected, instead of failing at first use hours later.
- **Secrets never leak.** Secrets render as an empty placeholder in `.env.example` and are excluded from error text and startup warnings. No real value from any `.env` file reaches the generated example, logs, or error output.
- **Dashboard credentials/key.** Set `AIUR_DASHBOARD_USERNAME` / `AIUR_DASHBOARD_PASSWORD` for machine Basic Auth and optional browser fallback. Google browser sign-in uses `AIUR_GOOGLE_CLIENT_ID` / `AIUR_GOOGLE_CLIENT_SECRET` ([GUI](/guide/gui)). `AIUR_SECRET_KEY_BASE` (at least 64 bytes, e.g. `openssl rand -base64 48`) overrides the cookie key; otherwise Aiur persists a mode-0600 key per instance under `~/.aiur/instances/`.

## Changing config on a running daemon

The daemon checks `.aiur/config` once per second and reloads valid changes without restarting. Running agent turns continue.

Settings read by live consumers, including `agent.max_concurrent_agents`, `agent.target_cpu_pressure`, and `agent.max_cpu_pressure`, apply live. Changing the configured agent cap during a live reload clears the max-agents override. Reloads that keep the configured cap preserve the override.

Settings documented as **read once at daemon start** need a restart; examples include `instance.id`, `instance.mode`, and `instance.role`.

`events.export.enabled` and `observability.telemetry_enabled` also require a restart. Changing the dashboard bind address or port (`server.host` or `server.port`) requires a restart to rebind the listener. Environment changes require a restart.

If a file change fails parsing or validation, Aiur keeps the last good config and raises `system.config.reload_rejected`. Check `aiur status`: `CONFIG RELOAD REJECTED` remains until a corrected config loads.

Deploy a build that recognizes a new config key before adding that key to `.aiur/config`. An older running build cannot apply a key it does not know, so keep the config compatible with the running build until the upgrade is deployed.

## Top-level

[Read this section](./configuration-daemon#top-level).

## agent_triggers

[Read this section](./configuration-daemon#agent_triggers).

## optimizer

[Read this section](./configuration-optimizer).

## executor

[Read this section](./configuration-daemon#executor).

## tracker

[Read this section](./configuration-tracker#tracker).

## polling

[Read this section](./configuration-tracker#polling).

## monitoring

[Read this section](./configuration-daemon#monitoring).

## webhooks

[Read this section](./configuration-tracker#webhooks).

## workspace

[Read this section](./configuration-daemon#workspace).

## worker

[Read this section](./configuration-daemon#worker).

## hooks

[Read this section](./configuration-daemon#hooks).

## prewarm

[Read this section](./configuration-daemon#prewarm).

## pr_watch

[Read this section](./configuration-daemon#pr-watch).

## pr_health

[Read this section](./configuration-daemon#pr-health).

## events

[Read this section](./configuration-daemon#events).

## release

[Read this section](./configuration-notes#release).

## upgrade

[Read this section](./configuration-daemon#upgrade).

## toolchain

[Read this section](./configuration-daemon#toolchain).

## alerts

[Read this section](./configuration-daemon#alerts).

## usage

[Read this section](./configuration-daemon#usage).

## netlify

| Key | Type | Default | Controls | <!-- generated-reference:config-configuration-24 -->
| --- | --- | --- | --- |
| `netlify.account_id` | string | nil | Netlify team/account ID to read. |
| `netlify.credit_alert_threshold` | integer | 0 | Emit a low-credit alert at or below this estimated balance; 0 disables the threshold. |
| `netlify.enabled` | boolean | false | Enable the read-only Netlify usage poller and dashboard card. |
| `netlify.poll_seconds` | integer | 900 | Netlify usage polling interval in seconds. |

## capacity

A project may only tighten the machine capacity policy (`machine:capacity.*` below).

| Key | Type | Default | Controls |
| --- | --- | --- | --- |
| `capacity.sources` | map | `{}` | Per-backend tightening of `machine:capacity.sources`. |
| `capacity.sources.<backend>.last_resort` | boolean | inherit | May set `true`; cannot clear a machine `true`. |
| `capacity.sources.<backend>.reserve.percent` | number | inherit | 0–100; at least the machine reserve. |
| `capacity.sources.<backend>.limits.daily_usd` | number | inherit | At most the machine limit; also `weekly_usd`, `monthly_usd`. |
| `capacity.sources.<backend>.limits.weekly_usd` | number | inherit | See `daily_usd`. |
| `capacity.sources.<backend>.limits.monthly_usd` | number | inherit | See `daily_usd`. |
| `capacity.limits` | map | `{}` | Tightening of `machine:capacity.limits`. |
| `capacity.limits.daily_usd` | number | inherit | At most the machine limit. |
| `capacity.limits.weekly_usd` | number | inherit | At most the machine limit. |
| `capacity.limits.monthly_usd` | number | inherit | At most the machine limit. |

It may lower a limit, raise a reserve, or add `last_resort`. A value that loosens
the machine policy fails config load, naming both layers. Billing, `serves`,
`reserve.accounts` and the default burn are machine-only.

At runtime, `aiur set capacity.sources.<backend>.reserve.percent <n>` may raise a
reserve; a value below the machine or project reserve is refused. The effective
value is the tightest of all layers; `aiur config explain capacity.<key>` names
the layer it came from and lists the others. Dispatch does not read the policy yet.

## elevenlabs

[Read this section](./configuration-integrations#elevenlabs).

## compaction

[Read this section](./configuration-daemon#compaction).

## observability

[Read this section](./configuration-daemon#observability).

## decisions

[Read this section](./configuration-daemon#decisions).

## server

[Read this section](./configuration-daemon#server).

## dashboard

[Read this section](./configuration-daemon#dashboard).

## dashboard_auth

[Read this section](./configuration-daemon#dashboard-auth).

## opencode

[Read this section](./configuration-integrations#opencode).

## experiments

[Read this section](./configuration-integrations#experiments).

## build_queue

[Read this section](./configuration-daemon#build-queue).

## Further sections

[Read this section](./configuration-daemon#further-sections).

## Machine settings (`~/.aiur/machine`)

This optional YAML file shares mobile settings and the `accounts` registry across
the machine, independently of repository workflows.

| Key | Type | Default | Validation |
| --- | --- | --- | --- |
| `machine:mobile.enabled` | boolean | `false` | Enables mobile access when consumed. |
| `machine:gateway.host` | string | `127.0.0.1` | IP address or resolvable host. |
| `machine:gateway.port` | integer | `4710` | 1–65535; zero cannot provide a stable paired endpoint. |
| `machine:gateway.endpoints` | string array | `[]` | Absolute HTTP(S) URLs without path, query, fragment or credentials. |
| `machine:gateway.capabilities` | string array | `[]` | Advertises up to 32 names like `assets:games` or `capability:gpu`. Each name ends in a slug of up to 29 lowercase letters, digits, underscores or hyphens, starting with a letter or digit. See [gateway placement](./cli-gateways#place-work-by-capability). |
| `machine:pairing.secret_ttl_seconds` | integer | `600` | 60–3600 seconds. |
| `machine:pairing.max_devices` | integer | `20` | 1–200 devices. |
| `machine:pairing.pin_rotation_grace_seconds` | integer | `604800` | At least 3600 seconds; applies to T-B transport. |
| `machine:transport.tls.cert_file` | path | `null` | Expands `~`; existence is checked by the transport consumer. |
| `machine:transport.tls.key_file` | path | `null` | Expands `~`; existence is checked by the transport consumer. |
| `machine:transport.tls.bind_host` | string | `null` | IP literal. |
| `machine:transport.tls.advertise_host` | string | `null` | DNS name without scheme or port. |
| `machine:transport.allow_cleartext_overlay` | boolean | `false` | Allows eligible overlay transport when consumed. |
| `machine:transport.cleartext_overlay_cidrs` | CIDR array | `["100.64.0.0/10", "fd7a:115c:a1e0::/48"]` | IPv4 or IPv6 prefixes; catch-all `/0` ranges are rejected. |
| `machine:projects` | list | `[]` | Repos this machine serves; duplicate `repo` (case-insensitive) or `config` is rejected. A write replaces the whole list. Read at daemon start (one project tree per entry; see [One daemon, several projects](/concepts/operating-aiur#one-daemon-several-projects)); `aiur gateway reload` applies additions and removals. |
| `machine:projects.repo` | string | required | `owner/name`. |
| `machine:projects.config` | path | required | Absolute or `~/`-relative path to the project's `.aiur/config`; expanded on load, never printed in errors. |
| `machine:projects.max_agents` | integer | `null` | At least 1; `null` means no project ceiling. |
| `machine:projects.priority` | integer | `null` | At least 0; lower is served first, `null` last. |
| `machine:capacity.max_agents` | integer | `null` | At least 1; `null` means no machine ceiling. |
| `machine:capacity.sources` | map | `{}` | Capacity policy per backend (`claude`, `codex`, `openrouter`, ...). A backend not listed has no reserve, no limit and is not last resort. |
| `machine:capacity.sources.<backend>.billing` | string | `unknown` | `subscription`, `prepaid`, `metered` or `unknown`. |
| `machine:capacity.sources.<backend>.last_resort` | boolean | `false` | Defer this source while any other allowed source exists. |
| `machine:capacity.sources.<backend>.serves` | string array | `[coding]` | Work kinds this source may take. |
| `machine:capacity.sources.<backend>.reserve.percent` | number | `0` | 0–100; remaining percent workers must leave on the reserved accounts. |
| `machine:capacity.sources.<backend>.reserve.accounts` | string array | all accounts | Which `agent.accounts.<backend>` entries the reserve covers. |
| `machine:capacity.sources.<backend>.limits.daily_usd` | number | `null` | Hard USD cap per UTC day; also `weekly_usd` and `monthly_usd` (UTC calendar periods). Non-negative. Applies to `metered` and `prepaid` sources only. |
| `machine:capacity.sources.<backend>.limits.weekly_usd` | number | `null` | See `daily_usd`. |
| `machine:capacity.sources.<backend>.limits.monthly_usd` | number | `null` | See `daily_usd`. |
| `machine:capacity.limits` | map | `{}` | Hard USD caps over all metered and prepaid sources together. |
| `machine:capacity.limits.daily_usd` | number | `null` | Also `weekly_usd` and `monthly_usd`. Non-negative. |
| `machine:capacity.limits.weekly_usd` | number | `null` | See `machine:capacity.limits.daily_usd`. |
| `machine:capacity.limits.monthly_usd` | number | `null` | See `machine:capacity.limits.daily_usd`. |
| `machine:capacity.default_burn_percent_per_hour` | number | `null` | Greater than 0, at most 100; burn assumed for a running agent before one is learned. |
| `machine:coordination.database_url_env` | string | `AIUR_LEASE_DATABASE_URL` | Name of an environment variable, never a URL. |
| `machine:coordination.offline_after_seconds` | integer | `180` | A gateway whose newest instance heartbeat is older than this raises one `system.gateway.<id>.offline` attention per outage, from the repository leader only; return closes it silently. Needs the shared store (`AIUR_LEASE_DATABASE_URL`); 30–86400 seconds. |
| `machine:push.enabled` | boolean | `false` | Master switch for push relay delivery. |
| `machine:push.send_timeout_ms` | integer | `5000` | Per-relay request timeout; 500–30000 ms. |
| `machine:push.outbox.max_age_seconds` | integer | `86400` | Maximum outbox age; 600–604800 seconds. |
| `machine:push.allow_loopback_relay` | boolean | `false` | Allows loopback relay URLs for tests and self-hosted development. |

Account registration, logout and settings writes preserve the other top-level
sections. Malformed machine files cause account writes to return an error without
replacing the file.

Missing or empty files use defaults. Machine settings never create or read
`~/.aiur/config`. The loader is available now; mobile commands and transport
consumers are introduced separately.

Unknown keys within these sections produce errors naming every offending dotted
key. Unknown top-level sections are ignored and preserved by partial writes.
Writes lose YAML comments, replace the file atomically with mode `0600`, and create
a missing `~/.aiur` directory with mode `0700`. Existing broader file permissions
do not prevent reading.

`Aiur.Machine.Settings.load/0` reads and validates the file each time; `get/0`
caches by modification time, size and inode. Both return `{:ok, settings}` or
`{:error, reason}`.

A failed reload retains the last good settings with its
`last_error` field set; deleting the file restores defaults. Callers requiring a
security decision must treat an unreadable file as mobile disabled.
