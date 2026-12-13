# Configuration reference: agent

Sections of the [configuration reference](/reference/configuration) covering `agent`, host-pressure admission, `agent.claude`, `agent.codex`, and model discovery.

## agent

| Key | Type | Default | Controls | <!-- generated-reference:config-configuration-agent-00 -->
| --- | --- | --- | --- |
| `agent.account_selection` | string | `balance` | Selects an enabled account by lowest weekly utilization (`balance`) or first configured name (`priority`). `headroom` follows backend preference, then ranks accounts within that backend. `smart` orders every allowed account by its projection to reset: an account that would leave usage unused goes first, one that would run dry goes last (see `agent.smart.*`). Unknown or stale accounts get one exploration per 120-second window; a fresh usage reading clears the window. See [Headroom dispatch](/concepts/headroom-dispatch). Usage-based selection applies to Claude and Codex; API-key account usage is unavailable. |
| `agent.accounts` | map | `%{}` | Machine-local account names enabled per harness, for example `{claude: [default, max]}`. The list is priority order; absent or empty keeps the existing single-account behavior. Claude and Codex use isolated profile directories; Kimi, DeepSeek, and OpenRouter use named API keys; Muse is unsupported. See [accounts by backend](/guide/claude-accounts). |
| `agent.backend_configs` | map | `%{}` | Provider-specific configuration, including per-backend settings and credentials for OpenAI-compatible backends. A backend listed in `agent.priority` is enabled automatically. |
| `agent.budget_broker_degraded_alert_after_seconds` | integer | 60 | How long the budget-broker timeout rate must persist before the single `system.github.budget_broker_degraded` alert raises (the dwell): a momentary blip that clears within this bound produces nothing, a sustained outage raises once with its duration. |
| `agent.budget_broker_degraded_retry_threshold` | integer | 5 | The retry count within the window above which the budget broker counts as degraded. Set from a measured quiet-period baseline — if the normal rate is zero, almost any sustained rate is worth surfacing — and kept above an isolated timeout, which must page nobody. |
| `agent.budget_broker_rate_window_seconds` | integer | 300 | The sliding window over which budget-broker-timeout retries are counted for the retry-rate signal. The individual retry is uninteresting; the rate is the signal. |
| `agent.build_gate_max_hold_seconds` | integer | 3600 | Absolute wall-clock cap on how long one build-gate slot may be held. The lease holder releases the slot at the cap and the daemon raises a needs-attention alert naming the command; `0` disables the backstop. |
| `agent.build_gate_retain_seconds` | integer | 120 | Maximum post-command window the lease holder keeps a slot after the wrapped command exits, gated on a descendant still consuming CPU. The holder releases the moment the retained tree goes idle, so this bounds only a genuinely-busy descendant (a runaway build), not an adopted idle daemon; `0` disables the courtesy. |
| `agent.build_nice` | integer | 10 | CPU nice adjustment (0–19) applied once to admitted build commands and inherited by descendants; 0 preserves launch priority. Nested builds reuse the lease without another adjustment. Build processes under registered agent relays remain counted by soft load/run-queue admission; build capacity also counts them. |
| `agent.build_start_stagger_seconds` | integer | 0 | Minimum spacing between local Mix build starts; 0 disables pacing. |
| `agent.capacity_starvation_alert_after_seconds` | integer | 60 | Minimum seconds a ready-work capacity-starvation condition must persist before `system.dispatch.capacity_starved` / `system.fleet.capacity.starved` raise. The below-target dispatch ramp clears itself within a few poll cycles, so this dwell keeps the intended ramp quiet while a genuine gate that outlives the bound still raises. |
| `agent.cgroup_memory_threshold` | float or nil | 0.8 | Holds new dispatch when cgroup v2 `memory.current - inactive_file` exceeds this share of `memory.max`. Null disables the container gate. |
| `agent.ci_failed_rework` | boolean | true | Reworks a ticket on a failed CI verdict; set `false` when CI runs outside hosted Actions. |
| `agent.ci_recovery_enabled` | boolean | true | Enables automatic CI recovery reruns; set `false` to disable them. |
| `agent.ci_recovery_max_per_head` | positive integer | 2 | Maximum automatic test retry rounds per pull request head. |
| `agent.ci_recovery_max_per_hour` | positive integer | 20 | Maximum recovery reruns admitted in a rolling hour. |
| `agent.ci_recovery_max_per_poll` | positive integer | 5 | Maximum recovery reruns admitted by one CI poll. |
| `agent.ci_wait_rewake_minutes` | positive integer | 5 | Re-wakes a CI-wait-paused agent for one recovery check when no terminal event arrives. |
| `agent.complexity_prompts` | map | `%{}` | Adds prompt guidance by complexity level. |
| `agent.declared_wait_alert_after_seconds` | integer | 86400 | Seconds from first observing a declared wait to raising a ticket attention. |
| `agent.dispatch_hold_attention_threshold` | integer | 3 | Consecutive dispatch declines caused by local GitHub budget holds on one ticket before Aiur raises an Executor attention. Earlier declines retry on the next dispatch poll; a successful dispatch validation or a different failure clears the count. |
| `agent.flake_repair_passes` | positive integer | 3 | Consecutive passes required for flake repair evidence. |
| `agent.git_identity.name`, `agent.git_identity.email` | string or nil | nil | Author and committer of agent commits on every backend. Aiur exports them as `GIT_AUTHOR_*` and `GIT_COMMITTER_*`, which override the operator's git config. An unset field uses the `tracker.github.bot_account` login, or `<login>@users.noreply.github.com`; with neither set, commits use `Aiur Agent <aiur-agent@users.noreply.github.com>` and the daemon logs one warning. Local workspaces also get a `commit-msg` hook that rejects AI co-author trailers and generated-with footers, and Claude settings that stop the CLI adding them. |
| `agent.headroom_reading_max_age_seconds` | integer | 1800 | Under `account_selection: headroom`, a usage reading older than this scores as unknown and shows its age; see [Headroom dispatch](/concepts/headroom-dispatch). |
| `agent.kind` | string | `codex` | Deprecated default backend; ignored when `agent.priority` is non-empty. |
| `agent.load_cooldown_seconds` | integer | 60 | Minimum interval between adaptive capacity reductions, and the longest an unchanged envelope holds in the 80–100% target band before probing upward while dispatchable work waits. |
| `agent.load_ramp_step` | integer | 1 | Capacity increase below 80% of the PSI target (at or below the load target in fallback). Each fresh recovered poll increases by at least this step, including after a sustained decrease; a valid saved safe level accelerates recovery toward that level. Below half target, recovery probes faster, up to three steps per poll. In the 80–100% target band, a poll grows by this step once the bounded hold expires while work waits. |
| `agent.load_resume_max_age_seconds` | integer | 3600 | Safe occupancy record lifetime; 0 disables resume. Five fresh samples demonstrate a level; sustained reductions lower it. Same scheduler count required. Adoption restores the greater of occupancy and the valid record (record bounded by the static cap); new admission still respects the cap. Empty fleets start at one; without a valid saved level, the first fresh sample holds. A shorter lifetime avoids resuming into a different load picture but may cold-start after a long downtime. |
| `agent.local_gate_ci_max_age_minutes` | positive integer | 15 | Trust cached green CI only this long to prevent stale-head actions. |
| `agent.local_gate_wait_steer_minutes` | positive integer | 20 | Green CI: steer only after this long waiting on local gate work. |
| `agent.local_gate_wait_stop_minutes` | positive integer | 30 | Stop after steer grace so the worker can refresh the PR body and hand off. |
| `agent.max_agent_duration_minutes` | integer | 60 | Active-runtime cap; the parked worker is released to rework or human-review. 0 disables it. |
| `agent.max_commands_per_turn` | integer or nil | nil | Optional shell-command cap per turn; null disables. Suggested value: 1,000. |
| `agent.max_concurrent_agents` | integer or nil | derived from available capacity | Global simultaneous-agent cap. When omitted under cgroup v2, it is the minimum of `max(2, schedulers + floor(schedulers / 4))` and `max(1, floor(memory.max / 4 GiB))`; finite CPU quota supplies floored schedulers. Explicit config wins. The adaptive envelope reduces effective concurrency under CPU pressure. [Fixer tickets](/reference/merge-policy) take the next free slot first, within this cap and the same pressure gates. |
| `agent.max_concurrent_builds` | integer | 4 | Caps local agent Mix verification and browser tests; 0 disables the concurrency cap. Busy or queued builds wait at the build gate without holding fleet dispatch. |
| `agent.max_consecutive_noop_turns` | integer | 2 | Consecutive continuation turns that changed nothing observable (no commit, no push, no working-tree change, no label change, no new input) before the loop stops and raises a needs-attention alert. Aiur can hand off an open PR to CI wait or human review, including rework whose head is newer than every blocking review. Without an open PR, an idle ticket moves to `agent:error`. A merged PR with no replacement can be handed to human review for a verdict. A stale handoff also moves to `agent:error`. Rework with open findings or an existing draft keeps its review state. After the first no-op turn the worker parks and waits for a queued ticket event or operator message instead of re-prompting (a pushed rework PR is handed off right away); the count survives the wake, so the bound caps wakes that still change nothing. A productive turn resets the count; 0 disables the bound. The bound also needs 20 minutes since the first no-change turn, so a worker waiting out a short job is not stopped by quick idle turns. The park lasts at most two minutes: on timeout the worker resumes with a normal turn and the surviving count still ends an idle ticket. |
| `agent.max_cpu_pressure` | float or nil | 20.0 | Linux CPU PSI `some avg60` ceiling in percent (greater than 0, at most 100). Holds new dispatch above the ceiling; null disables it. Independent of scheduler count; avg10 is diagnostic and does not gate dispatch. |
| `agent.max_dispatches_per_ticket` | integer | 0 | Per-ticket dispatch latch; 0 disables the latch. |
| `agent.max_input_tokens_per_turn` | integer or nil | nil | Optional turn input-token cap; null disables it. Suggested starting value: 20,000,000. |
| `agent.max_load_average` | float or nil | 1.5 | Per-scheduler load ceiling used only when CPU PSI is unavailable. Uses CPU corroboration when available, otherwise raw load; null disables it. |
| `agent.max_repeated_identical_commands` | integer | 5 | Five tolerates brief polling; steer at 5 identical results and stop at 6. `0` disables it. |
| `agent.max_retry_attempts` | integer | 3 | Failed-turn retry count. |
| `agent.max_retry_backoff_ms` | integer | 300000 | Retry backoff ceiling in milliseconds. |
| `agent.max_turns` | integer or nil | nil | Per-issue turn cap; nil is uncapped. |
| `agent.max_turns_by_complexity` | map | `%{}` | Per-complexity turn caps. |
| `agent.min_free_memory_mb` | integer or nil | nil | Host `MemAvailable` floor shared by dispatch and the Mix build gate. For containers with a usable cgroup v2 memory limit, the dispatch memory gate uses `memory.current - inactive_file` instead. |
| `agent.mix_scheduler_cap` | integer | 4 | Caps schedulers in agent-launched Mix BEAMs. |
| `agent.nice` | integer | 10 | CPU nice adjustment (0–19) for local agent processes, relative to the daemon, inherited by their tools and builds. Keeps the daemon ahead of its own workers for CPU when they share a cgroup; 0 starts agents at the daemon's priority. Applies to agents started after the change. |
| `agent.non_closing_merge_marker` | string | `needs-triage` | Legacy setting accepted for existing configs. |
| `agent.overlap_hot_paths` | array | `[]` | GitHub ticket dispatch waits when repository-relative file globs overlap running work; an empty list disables the gate. |
| `agent.pricing_policy.avoid_peak_pricing` | boolean | `true` | Routes around peak-pricing windows through `agent.priority`; `false` follows the list exactly and never changes spend reporting. When the window cannot be determined, routing never moves work (it fails toward not rerouting). Inspect the current window and next boundary with `mix aiur.pricing_window`. |
| `agent.prior_work_continuation` | boolean | true | Lets a resumed ticket continue existing workspace work when policy permits. |
| `agent.priority` | array | `[]` | Ordered dispatch preference, as **routes** (`backend`, `backend:model`, or `backend@account`); see [Routes in `agent.priority`](#routes-in-agent-priority). Presence makes a backend dispatchable, the first available entry is the default, and limits advance to the next entry until recovery. A non-empty list replaces `agent.kind`, `agent.switch_model_on_ratelimit`, and `backend_configs.<b>.enabled`. |
| `agent.rate_limit_fallback` | string | `claude` | Deprecated automatic recovery backend for an already-running agent; derived from the first eligible `agent.priority` entry after the primary when set; `""` disables it. In hosted mode the effective target must have a statically API-key-only registry account contract, so the default `claude` fallback is invalid. |
| `agent.rate_limit_primary` | string | default backend | Deprecated primary backend watched for automatic rate-limit recovery; derived from `agent.priority` when set. |
| `agent.relay` | boolean | true | Runs local Codex app-server and headless Claude behind a detached relay that retains provider output between controller connections. `false` uses the direct Port transport. Remote SSH workers keep their existing transport; normal stop and the BEAM-death watchdog still reap agents. On Linux the relay adopts every process an agent command leaves behind, even one that called `setsid` or was orphaned, and kills it at each turn's start and end and when the provider exits; the direct Port transport does not. |
| `agent.relay_orphan_timeout_seconds` | integer | 1800 | Stops the provider process group after this many seconds without a relay controller. Must be positive. |
| `agent.remote_control` | boolean | false | Opts RC-capable backends into remote control. |
| `agent.reserved_slots` | map | `%{}` | Slots held for tickets carrying a label, as `label: count`. While a dispatchable ticket carries the label and fewer than `count` agents with it are running, that many slots go to no other ticket; the next such ticket takes the first free one. Labels match case-insensitively. A ticket held back this way waits as `reserved_slot`. |
| `agent.resource_concurrency` | boolean | false | Use measured host, cgroup, build, and provider readings to set the dispatch ceiling. |
| `agent.routing` | map | `%{}` | Maps complexity levels to backend/model/effort routing. A value is one route (`"claude:sonnet"`) or, for `account_selection: headroom`, a list of the routes that level allows (`["claude:sonnet", "codex:gpt-5.5:high"]`). Every other policy and reader uses the list's first route. Claude takes no effort segment: `claude:sonnet:medium` is rejected. |
| `agent.routing_candidates` | map | `%{}` | Read-only: every level's route list, derived from list values in `agent.routing`. A value set here is ignored. |
| `agent.rtk.enabled` | boolean | false | Enables the Agent output compression panel on the analytics page, which reports rtk's host-level output savings when available. Aiur does not install, enable, or disable rtk's hook and does not enforce this setting at agent dispatch. A host-wide rtk hook applies to every agent regardless of this setting; the operator owns the hook and must exclude `gh` (`exclude_commands = ["gh"]` under `[hooks]`), because `gh` in an agent workspace is the GitHub quota guard and rtk must not rewrite it. The analytics panel reports rtk's status, including when its probe detects that `gh` would be rewritten, but cannot disable the hook. At daemon startup Aiur also checks the host hook, independent of this setting, and raises an informational alert when it would rewrite `gh`. |
| `agent.run_queue_threshold` | float or nil | nil | Optional per-scheduler runnable ceiling used only when CPU PSI is unavailable. Subtracts CPU niced above the daemon and outside registered fleet-agent trees; holds above the scaled ceiling only below 60% reclaimable CPU; null disables it. |
| `agent.saturation_log_enabled` | boolean | true | Records host and VM diagnostics when sustained load crosses the saturation threshold. |
| `agent.skills` | map | `%{}` | Maps a ticket's lane, owning feature, epic, labels and complexity to the skills its worker loads first. A project `.aiur/config` inherits `agent.skills` from `~/.aiur/config` and overrides it per entry; see [skills](/skills#matching-skills-to-a-ticket). |
| `agent.skills.by_complexity` | map | `%{}` | Complexity level to skill names. |
| `agent.skills.by_epic` | map | `%{}` | Epic slug to skill names. The epic is the one that holds the ticket's owning feature in the build-order registry. |
| `agent.skills.by_feature` | map | `%{}` | Owning feature slug to skill names. |
| `agent.skills.by_label` | map | `%{}` | Ticket label to skill names. A `skills:<name>` label selects the same entry, or names one skill directly. |
| `agent.skills.by_lane` | map | `%{}` | Lane slug to skill names. A lane comes from the `lane:`, `area:` and `build-lane:` label suffixes and from a configured lane's label matchers. |
| `agent.skills.preload_max_bytes` | integer | `32768` | Byte budget for skill instructions inlined into the cold prompt. A mapped set past it never blocks dispatch: skills are inlined in mapped order while they fit and the rest are listed in the prompt with their paths to read on demand; one attention is raised per distinct over-budget set. |
| `agent.skills.recommended` | map | `%{}` | The same five `by_*` maps, for skills that fit the ticket but are not inlined: the worker sees each one's name, description and path, and loads it on demand. Never counts against `preload_max_bytes`. See [recommended skills](/skills#recommended-skills). |
| `agent.skills.strict` | boolean | `false` | Makes mapped skills a dispatch requirement. When `true`, a mapped skill with no `SKILL.md` in the workspace starts no worker: the ticket pauses as a preflight failure and an attention alert names the ticket, the skills and their mapping reasons. When `false`, the same case dispatches and raise a warning alert. |
| `agent.smart.at_risk_before_metered` | boolean | false | Under `account_selection: smart`, rank `at_risk` subscription accounts ahead of pay-per-token (`metered`) sources instead of after them. |
| `agent.smart.promote_waste_percent` | number | 15 | Under `account_selection: smart`, the projected unused percent at reset that promotes an account inside `promote_within_hours`. It stays promoted until the projection falls below half this value. |
| `agent.smart.promote_within_hours` | number | 48 | Under `account_selection: smart`, an account whose reset is this many hours away or fewer can be promoted ahead of the static order as `expiring`. See [Smart selection](/concepts/headroom-dispatch#smart-selection). |
| `agent.smart.recompute_seconds` | integer | 300 | Under `account_selection: smart`, how long one computed order is reused before the accounts are classified again. |
| `agent.smart.risk_margin` | number | 0.1 | Under `account_selection: smart`, an account is `at_risk` (demoted) when it would run dry before `hours_to_reset * (1 - risk_margin)`. It stays demoted until it would last to its reset. Between 0 and 1. |
| `agent.stall_timeout_ms` | integer | 3600000 | Final watchdog; Codex probes every 60s, then replaces silence. 0 disables only this watchdog. |
| `agent.switch_model_on_ratelimit` | array | `[]` | Deprecated claim-time fallback order; ignored when `agent.priority` is non-empty. |
| `agent.synthetic_load_kill_detected` | boolean | false | When false, a busy loop detected by behaviour and any orphaned generator are report-only: logged with pid and command line and alerted once, but left running. Set true to kill them too (busy loops above the cap, orphans outright). |
| `agent.synthetic_load_process_cap` | integer or nil | nil | Caps synthetic CPU load generators per agent process tree; nil derives `max(1, cores / 4)` and 0 disables the guard. A generator is a known command (`yes`, `stress`, `stress-ng`) or any process seen busy-looping for 10 seconds: runnable and burning CPU with no read/write syscall, no new page fault and no voluntary context switch. A tree with at least as many spinning processes as the host has cores is flagged after one sample (about a second) instead. Known commands above the cap are killed. A generator that outlives its agent command (its session leader has exited or init adopted it, and its working directory is under `workspace.root`) is flagged regardless of the cap; that orphan scan is skipped when `workspace.root` is the home directory or one of its ancestors. Every kill or first sighting raises an alert naming the workspace that wakes the Executor: the ticket's `ticket.<N>.agent.attention.synthetic-load` attention, or `system.agent.synthetic_load_cap` when no ticket is known (an orphan). |
| `agent.target_cpu_pressure` | float or nil | 10.0 | AIMD target for Linux CPU PSI `some avg60`, in percent (greater than 0, at most 100); null disables it. After 3 fresh above-target samples and the decrease cooldown, floors the reduction at half occupied slots or the recorded safe level, capped at the current envelope; while the signal stays at or above target the envelope holds at that floor, because admission is already blocked there. Fresh samples below 80% of target ramp by at least `load_ramp_step` per poll until the configured cap; the safe level only accelerates the initial resume and never caps later growth. Between 80% of target and the target the envelope holds, but the hold is bounded: once it has outlasted `load_cooldown_seconds` while dispatchable work waits, each poll probes upward by one step instead of holding indefinitely. Unavailable samples reset the streak and never count as zero. |
| `agent.target_load_average` | float or nil | 1.0 | Per-scheduler adaptive target used only when CPU PSI is unavailable; null disables it. Keeps the legacy 3-sample decrease streak, cooldown, and below-target recovery. |
| `agent.turn_timeout_ms` | integer | 3600000 | Backstop timeout for one turn. |
| `agent.unreviewed_pr_age_limit_minutes` | positive integer | 120 | Re-raises ready PRs with green CI and no review after this many minutes; reminders repeat with the same interval. |
| `agent.usage_floor_percent` | integer | 5 | Dispatch skips a backend or account whose freshest usage reading shows this percentage or less remaining in any rate window, and takes the next allowed route. `0` disables the floor. Override per backend with `agent.backend_configs.<backend>.usage_floor_percent`. A reading that is unknown or stale never floors a route, and a running agent is never stopped by it. See [Usage floor](/concepts/headroom-dispatch#usage-floor). |

### Routes in `agent.priority`

Each entry is a **route**, not just a backend name. A route uses the same grammar `agent.routing` has always used:

```
<backend>[:<model>[:<effort>]][+remote]
```

- `claude`: the backend's own direct connection, exactly as before.
- `openrouter:anthropic/claude-sonnet-5`: that model reached through OpenRouter.

A colon-free entry means what it has always meant, so **existing configs need no change**.

An entry may end in `@account` (`claude@everdred`) to place one account at that position. It needs `account_selection: headroom`, no model segment, and an account listed in `agent.accounts.<backend>`. This interleaves accounts and backends, as in `[claude@everdred, codex, claude@default]`; see [Headroom dispatch](/concepts/headroom-dispatch).

For reload timing, live and restart-only settings, and recovery from rejected changes, see [Changing config on a running daemon](/reference/configuration#changing-config-on-a-running-daemon).

The effort segment must be one the backend accepts. Headless `claude` takes no effort segment, so write `claude:sonnet`. Append `+remote` to route through the Claude REPL, which accepts `low`, `medium`, `high`, `xhigh` and `max`: `claude:sonnet:medium+remote`.

```yaml
agent:
  priority:
    - claude                                # Anthropic direct
    - openrouter:anthropic/claude-sonnet-5  # same model, billed by OpenRouter
    - codex                                 # OpenAI direct
    - openrouter:moonshotai/kimi-k2.7-code  # no direct Moonshot key: OpenRouter only

  backend_configs:
    openrouter:
      provider:
        order: [Anthropic, "Together AI"]
        allow_fallbacks: true
        ignore: [Azure]
        sort: price

  pricing_policy:
    avoid_peak_pricing: true
```

**A model reachable two ways may appear twice, and the order is the fallback order.** Duplicate *routes* are rejected; duplicate backends are not.

| Model name | Behavior |
| --- | --- |
| Full provider slug | Canonical form and cost-reporting key. |
| Short family alias | Resolves to the newest matching concrete slug before the request, so normal pricing applies. |
| Alias claimed by multiple vendors | Rejected during config load. |
| Aggregator ID beginning with `~` | Rejected because its target can change during a run. |

**OpenRouter needs an explicit model.** It fronts a catalog rather than a product, so a bare `openrouter` entry is a config error.

**An untagged model never falls back to OpenRouter implicitly.** Bare `claude` means direct-only, always. Routing through OpenRouter is something you write.

#### What happens when a route fails

A session-limit refusal pauses the worker without spending a retry. Aiur trusts the Claude CLI's own API-error marker (aiur-claude forwards it as `provider_error`) or CLI stderr, never assistant text alone. A configured fallback can take over. Otherwise a valid reset time allows resume on a later poll, subject to capacity and operator pauses.

A `billing_error` marker also pauses the worker. It has no reset time, so the worker resumes only after Aiur confirms the provider has recovered.

Claude workers also receive `AIUR_MCP_SOCKET_DIR`, a short private MCP socket path. Workspace `TMPDIR` stays isolated.

A Claude reset timestamp that already passed is discarded. Without a valid deadline, recovery requires a fresh provider observation. Pending resume requests retain their identity until acknowledgment, leaving other paused tickets eligible on subsequent polls.

A Codex usage-limit refusal (`codexErrorInfo: usageLimitExceeded` on an `error` notification or a failed `turn/completed`) takes the same path. Aiur reads only the error fields, never assistant or tool text. The ticket status reads `provider_limited`, not `waiting_for_human`.

The Codex reset comes from the exhausted window's numeric `resetsAt` in `account/rateLimits`. Without it, Aiur reads the refusal text, such as "try again at Sep 21st, 2026 6:26 PM", and rounds it up to the end of that minute.

The text names no zone. Aiur reads it in `agent.codex.reset_time_zone`, or in the daemon host's zone when that key is unset. A clock time that passed in the last two hours, or a date without a year that passed in the last day, is not moved a day or a year ahead.

A text reset that already passed never resumes the worker at once. Aiur sets the reset to the refusal time plus `agent.codex.reset_min_delay_seconds` (default 300). A future text reset and the numeric `resetsAt` are kept as they are.

A usage-limit refusal that comes within two hours of the previous one for the same backend backs off. The second refusal holds the backend for 10 minutes, and each later one doubles the hold, to at most one hour. A later provider reset still wins.

Claude clock hints with an IANA timezone are converted to UTC; unknown reset times require a fresh recovery observation.

| Cause | Behaviour |
| --- | --- |
| **No API key configured** | The route is skipped at selection time and the next entry is used. Named once at startup in the log, not per claim. If *every* entry lacks its key, aiur fails loudly rather than dispatching nothing. |
| **Usage or rate limit (429)** | Advances to the next entry and records the backend in `model-usage.json` with its reset time. Self-healing. |
| **Out of credit (402)** | Advances like a usage limit; the paused claim moves to the next available entry without the ten-minute wait. A fresh provider meter reading of a $0 balance skips the backend before any request. |
| **Transient error (5xx, timeout, malformed response)** | Retries, then advances **for that claim only**, and raises an operator attention. Deliberately *not* written to `model-usage.json`: that file means "rate-limited until `reset_at`", and recording an outage there would make the outage indistinguishable from a quota event. |
| **Auth rejected (401)** | Does **not** advance. Hard failure plus an attention. A key that is present and wrong is a config error, and falling through would move spend silently onto another route while the broken credential stayed hidden. |

#### `agent.backend_configs.<backend>`

| Key | Type | Default | Controls | <!-- generated-reference:config-configuration-agent-01 -->
| --- | --- | --- | --- |
| `agent.backend_configs.<backend>.api_key_env` | string | backend registry value | Names the environment variable containing the backend API key. |
| `agent.backend_configs.<backend>.balance_baseline` | number or nil | nil | Seeds prepaid-balance usage tracking for backends that expose a balance API. |
| `agent.backend_configs.<backend>.base_url` | URL string | backend registry value | Overrides the registry endpoint for an OpenAI-compatible backend. |
| `agent.backend_configs.<backend>.command` | string | backend registry command | Overrides the backend command used for model discovery and setup where supported. |
| `agent.backend_configs.<backend>.command_sandbox.path` | array of absolute paths | `[]` | Directories added to the sandbox `PATH` (for example the directory holding `node`). Each entry is also bound read-only so it is reachable. Same path rules as `read_only_binds`. `/etc/alternatives` is always bound read-only when it exists. |
| `agent.backend_configs.<backend>.command_sandbox.read_only_binds` | array of absolute paths | `[]` | Host paths bound read-only at the same path inside the `exec_command` sandbox of an OpenAI-compatible backend. Missing paths are skipped. Refused at load: a relative path, a `..` segment, `/`, the operator home, and anything under `~/.aiur`. |
| `agent.backend_configs.<backend>.command_sandbox.writable_binds` | array of absolute paths | `[]` | Host paths bound writable at the same path inside the `exec_command` sandbox, for a cache outside the workspace. Same path rules and missing-path behavior as `read_only_binds`. |
| `agent.backend_configs.<backend>.default_model` | string or nil | backend registry value | Overrides the registry fallback model for an OpenAI-compatible backend; `model` takes precedence. |
| `agent.backend_configs.<backend>.enabled` | boolean | backend registry default | Explicitly enables or disables dispatch for the backend. `agent.priority` takes precedence by enabling every backend it names. |
| `agent.backend_configs.<backend>.management_api_key_env` | string or nil | backend registry value | Names the environment variable containing a provider's usage-management API key. |
| `agent.backend_configs.<backend>.max_output_tokens` | integer | 16000 | Output-token cap sent as `max_tokens`; OpenRouter reserves credit for it. |
| `agent.backend_configs.<backend>.model` | string or nil | nil | Selects the backend's default model where the backend accepts a configured model. |
| `agent.backend_configs.<backend>.quirks.image_input` | boolean | false | Offers the `view_image` tool, which attaches a workspace PNG, JPEG, GIF or WebP (up to 5 MiB) to the next request. Set it only when the routed model accepts image input. |
| `agent.backend_configs.<backend>.quirks.local_concurrency_limit` | boolean | backend registry value | Applies aiur's local concurrency slot around backend requests. |
| `agent.backend_configs.<backend>.quirks.openrouter_metadata` | boolean | backend registry value | Enables OpenRouter endpoint metadata used for billing attribution. |
| `agent.backend_configs.<backend>.quirks.openrouter_trace` | boolean | true for openrouter; false elsewhere | Adds OpenRouter Broadcast identity. |
| `agent.backend_configs.<backend>.quirks.reasoning_content_replay` | boolean | backend registry value | Replays reasoning content when the backend requires it in later requests. |
| `agent.backend_configs.<backend>.quirks.text_tool_fallback` | boolean | backend registry value | Parses text-encoded tool calls when the backend does not return structured calls. |
| `agent.backend_configs.<backend>.transport` | string | backend registry value | Overrides the OpenAI-compatible transport with `chat_completions` or `responses`. |
| `agent.backend_configs.<backend>.usage_floor_percent` | integer | `agent.usage_floor_percent` | Overrides the remaining-usage floor for this backend only, so one login can rest earlier or later than the others. `0` disables the floor for this backend. See [Usage floor](/concepts/headroom-dispatch#usage-floor). |

#### `agent.backend_configs.openrouter`

OpenRouter has its own routing controls, and aiur can use them two ways: name the upstreams yourself, or hand upstream and model choice to OpenRouter's router.
`agent.priority` still decides which route a ticket dispatches on; this block decides what that route tells OpenRouter.

Both modes live under `provider`, every field is optional, and a config with no block sends nothing so OpenRouter's default routing applies.
Unknown fields are rejected at config load, so a misspelled key is an error rather than a request OpenRouter quietly ignores.

**Pinned.** Name the providers in the order you want them used, and stop OpenRouter crossing to others:

```yaml
agent:
  backend_configs:
    openrouter:
      provider:
        order: [Anthropic, Together AI]
        ignore: [Azure]
        allow_fallbacks: false
```

**Handed off.** Rank by price instead: `sort: price` with no `order` is "cheapest available", and `max_price` caps what you are willing to pay:

```yaml
agent:
  backend_configs:
    openrouter:
      provider:
        sort: price
        max_price:
          prompt: 0.5
          completion: 1.5
        data_collection: deny
```

**Model sets.** A route may name several models and let OpenRouter pick between them.
The first is the request's primary and the rest become OpenRouter's `models` fallback list, sent with `sort: price` unless the route pins an `order`.

Cost is attributed to the model and provider that actually served the request, read from the response, not to the set that was asked for.

```yaml
agent:
  priority:
    - openrouter:{deepseek/deepseek-v4.1-flash-1017, deepseek/deepseek-v4-flash}
```

**Named sets and per-route overrides.** `routes` is keyed by the route's model segment, so one route can stay pinned while another hands routing off.
An entry may name a `models` set, a `provider` block, or both; `provider` here layers over the block above.

```yaml
agent:
  priority:
    - openrouter:anthropic/claude-sonnet-5  # pinned to Anthropic
    - openrouter:cheap                     # cheapest of two DeepSeek models

  backend_configs:
    openrouter:
      provider:
        sort: price
      routes:
        anthropic/claude-sonnet-5:
          provider:
            only: [Anthropic]
            allow_fallbacks: false
        cheap:
          models: [deepseek/deepseek-v4.1-flash-1017, deepseek/deepseek-v4-flash]
```

The table below lists every field aiur forwards.

| Key | Type | Default | Controls | <!-- generated-reference:config-configuration-agent-02 -->
| --- | --- | --- | --- |
| `agent.backend_configs.openrouter.provider.allow_fallbacks` | boolean or nil | omitted | Whether OpenRouter may cross to another upstream within one request. |
| `agent.backend_configs.openrouter.provider.data_collection` | string or nil | omitted | `allow` or `deny`: whether a request may route to upstreams that train on or retain prompts. |
| `agent.backend_configs.openrouter.provider.ignore` | array of strings or nil | omitted | Upstream providers to exclude. |
| `agent.backend_configs.openrouter.provider.max_price` | map or nil | omitted | Price cap per million tokens, as `{prompt: <number>, completion: <number>}`; OpenRouter skips upstreams priced above it. |
| `agent.backend_configs.openrouter.provider.only` | array of strings or nil | omitted | Restricts a request to these upstream providers. |
| `agent.backend_configs.openrouter.provider.order` | array of strings or nil | omitted | Preferred upstream providers, most preferred first. |
| `agent.backend_configs.openrouter.provider.quantizations` | array of strings or nil | omitted | Restricts the request to these quantization levels (`int4`, `int8`, `fp8`, `fp16`, `bf16`, `fp32`, `unknown`). |
| `agent.backend_configs.openrouter.provider.require_parameters` | boolean or nil | omitted | Only route to upstreams that support every request parameter aiur sends. |
| `agent.backend_configs.openrouter.provider.sort` | string or nil | omitted | `price`, `throughput`, or `latency`. `price` with no `order` means "cheapest available". |
| `agent.backend_configs.openrouter.routes` | map | `%{}` | Per-route overrides keyed by the route's model segment or by a named model set. Each entry takes `provider` (same fields as the block above) and/or `models` (a non-empty list of model slugs). |
| `agent.backend_configs.openrouter.routes.<route>.models` | array of strings or nil | omitted | Names a model set: the route sends these as OpenRouter's `models` list and the first one is its primary model. |
| `agent.backend_configs.openrouter.routes.<route>.provider` | map or nil | omitted | Provider preferences for this route only, layered over `agent.backend_configs.openrouter.provider`. |

#### `agent.backend_configs.muse`

Select `muse` in `agent.priority` to dispatch native Muse sessions. `aiur init` asks separately before trusting an agent workspace; selecting Muse alone leaves that trust disabled. Enable it only for workspaces whose skills and rules you intend Muse to load. Muse CLI authentication is handled by `muse auth` outside Aiur's config.

Muse listener `steer` mode uses MSP `turn/steer` to target the running turn without cancelling it. Support is experimental pending a real Muse smoke test. Rejected or unacknowledged input returns to the next turn's queue. If Muse accepts input but its receipt is lost, that boundary retry can deliver the input twice.

Local Muse sessions retain a native session handle across Aiur restarts. Aiur starts a fresh session only when Muse explicitly reports that the stored session was not found. Other resume errors, including a busy session, timeout, or mismatched session identity, remain failures to preserve conversation continuity.

Remote workers and Claude Remote Control are unsupported for Muse.

| Key | Type | Default | Controls | <!-- generated-reference:config-configuration-agent-03 -->
| --- | --- | --- | --- |
| `agent.backend_configs.muse.approval_mode` | string | `onRequest` | Muse approval mode: `allowAll`, `promptUnmatched`, `onRequest`, or `denyUnmatched`. |
| `agent.backend_configs.muse.command` | non-empty string | `muse serve` | Command launching the native Muse MSP server. |
| `agent.backend_configs.muse.model` | string or nil | nil | Optional Muse model override; omit to use the CLI default. |
| `agent.backend_configs.muse.provider_id` | string or nil | nil | Optional Muse provider identifier. |
| `agent.backend_configs.muse.trust_workspace` | boolean | `false` | Allows Muse to load workspace-local skills and rules. `aiur init` asks explicitly before writing `true`. |

#### Cost attribution

| Cost case | Attribution |
| --- | --- |
| `openrouter:anthropic/claude-sonnet-5` | Uses OpenRouter's price row because OpenRouter bills the request, even when Anthropic serves it upstream. |
| Same model through direct and OpenRouter routes | Keeps separate identities and may carry different rates. |

Local Codex turns use Aiur's shared build admission.

| Build-gate behavior | Detail |
| --- | --- |
| Admission failure | Mix does not run and the ticket reports status `125`. Repair the reported metadata or lock directory, `flock`, or `python3` dependency, then restart or re-dispatch the agent. |
| `BUILD GATE DEGRADED` | Stop the old fleet, confirm no old Mix verification remains, then clear only the legacy records named in the message. |
| `BUILD GATE HOLDER` / `BUILD GATE QUEUED` | `aiur status` names every held lease: `slot=`, the owning `pid`, the quoted `command`, and how long it has been `held` (or `waiting` while queued). This tells a correctly-busy gate apart from one pinned by a leaked or dead process. A slot whose command process group is gone renders as `held without a command` (and its HOLDER line gains `(command gone)`), so `BUILD GATE n/n active` never claims work is happening when nothing is. |
| Hold-timeout backstop | A slot held past `agent.build_gate_max_hold_seconds` (default 1h) is released by the lease holder itself, which logs and leaves a durable `slot-N.hold-timeout` marker. `aiur status` prints those as `BUILD GATE TIMEOUT` lines, and the daemon raises a needs-attention alert naming the command — the same backstop bounds both a leaked holder waiting on reparented daemons and a `--trace` run that monopolises a slot. |
| Post-command retain | After the wrapped command exits, the holder keeps the slot only while a descendant is still consuming CPU (`agent.build_gate_retain_seconds`, default 120s, is the ceiling for that busy descendant). A descendant tree that goes idle for one second is treated as an adopted session daemon (`dbus-daemon`, `gnome-keyring-daemon`), so the slot is released immediately and nothing is signalled — the keyring daemon holds the fleet's GitHub credential. The effective retain is observable in `aiur status` (`retain_seconds=`) and in the `lease_retained` gate log line. |
| Dead holder | A lease whose holder has exited is released automatically: Linux releases the flock with the process, and the PID fallback reclaims a slot whose recorded owner and process group are gone. A legitimately long-running build with a live holder keeps its lease; only the absolute max-hold backstop reaps by elapsed time. |
| Browser tests | Playwright CLI runs (including `src/browser`) share the host cap and serialize per workspace; only the wrapper holds the workspace lock, so a crashed run's surviving browser child does not keep it. Run only affected browser specs locally; CI runs the full harness. |
| Explicit opt-out | Set `agent.max_concurrent_builds: 0`, set `agent.build_start_stagger_seconds: 0`, and omit `agent.min_free_memory_mb`. This removes every build safeguard. |

Build admission covers direct `mix compile`, `mix test`, `mix lint`, `mix credo` and `mix dialyzer`, `mix do` compounds (`+` or comma), `elixir -S mix`, and `mise exec` / `mise x` after `--` or in a simple `-c` / `--command` string. One compound or nested wrapper chain holds one live-token lease.

Reviewer worktrees run `<repo>/scripts/build-gate mise exec -- mix lint` from `src/`. Set the fleet's `AIUR_BUILD_GATE_DIR` and `AIUR_BUILD_GATE_SLOTS` (required) and copy its other `AIUR_BUILD_*` and `AIUR_MIN_FREE_MEMORY_MB` values. The command holds one `review` lease shown in `aiur status`, keeps its exit status, and fails closed.

Malformed compounds and command strings that could hide a Mix build fail with status `125`. This is a cooperative PATH/shell boundary: aliases of Aiur's wrappers are canonicalized, but deliberately invoking a separate real executable by absolute, relative, or symlinked path bypasses the entrypoint and is not admitted.

## Host-pressure fleet admission

Fleet admission uses CPU PSI and configured reserves, falling back to load when PSI is unavailable, and fails open on missing reserve measurements.

Daemon releases default to `+sbwt none +sbwtdcpu none +sbwtdio none` to lower idle CPU on shared hosts and avoid triggering CPU-PSI dispatch holds with scheduler spinning; operators can override the release VM args with `RELEASE_VM_ARGS`.

| Signal | Admission behavior |
| --- | --- |
| CPU pressure and AIMD | `agent.max_cpu_pressure` is the hard Linux CPU PSI `some avg60` ceiling and always uses raw host pressure. The soft `agent.target_cpu_pressure` AIMD signal discounts measured CPU from niced processes outside the daemon and registered fleet-agent process trees, such as Executor review work. Detached agent relays are included through the process reaper registry, so their niced build descendants remain counted. After 3 fresh overload samples and `agent.load_cooldown_seconds`, AIMD floors its reduction at half occupied slots or the recorded safe level, capped at the current envelope; it adds `agent.load_ramp_step` only below 80% of target. |
| PSI-unavailable fallback | `agent.max_load_average`, `agent.target_load_average`, and optional `agent.run_queue_threshold` use per-scheduler load and run queue; CPU corroboration applies when available, otherwise raw load. Status explicitly names the fallback. |
| Memory, file descriptors, and provider limits | Defer new dispatch while their configured reserve or limit is exhausted. In the default mode, build concurrency, stagger, and nice throttle build bursts separately from dispatch. |
| Recovery | Gates reopen when pressure clears; unavailable CPU pressure does not count as a zero-pressure recovery sample. |

| Hold signal | Where it appears |
| --- | --- |
| Idle rows | `backing off` |
| Dashboard and status | `capacity_hold` with CPU pressure percent or free memory and its threshold; load fallback is explicitly identified. |
| Telemetry | `capacity_hold` and `capacity_resumed` |
| Alert feed | Debounced `system.fleet.capacity.backoff` |

Holds limit only new admissions. Running agents and agent-spawned sub-agents continue.

One [rebase-only rework](/reference/merge-policy#rebase-only-rework-priority) at a time starts despite a CPU hold or a full fleet.

### Resource-based dispatch ceiling

Set `agent.resource_concurrency: true` to start at one slot and cap dispatch at the lower of the configured and session limits. The existing hard admission gates still apply. Running agents keep their slots when the ceiling falls.

With dispatchable work waiting, fresh healthy readings must span `agent.load_cooldown_seconds` (at least 10 seconds) before each one-slot increase.

Missing or stale readings, a build holding a slot, or a gap longer than two normal dispatch intervals interrupt the hold. A fresh pressure reading halves the ceiling on the dispatch cycle, down to a minimum of one.

These readings determine whether the ceiling can rise or needs to fall.

| Reading | Pressure threshold |
| --- | --- |
| Host CPU PSI `some avg10` | Above `agent.target_cpu_pressure` (10% if unset). |
| Host memory PSI `some avg10` | Above 1%. |
| Host `MemAvailable` | Below `agent.min_free_memory_mb` (1024 MB if unset). |
| Cgroup headroom | CPU PSI above the host target in `aiur.slice` (or the daemon's CPU-limited cgroup). Memory use excluding inactive file cache above `agent.cgroup_memory_threshold` (80% if unset) of the lower finite `memory.high` or `memory.max`. Aiur reads its enclosing or nearest `aiur.slice`, or its own cgroup. |
| Build gate | All configured build slots active. |
| Provider budget | Below 10% projected headroom above reserve on the best open coding route, using the same reading as `aiur capacity`. |

`aiur status`, `aiur agents`, and the dashboard show the effective ceiling, its binding signal, and the age of its observation. An unknown signal has no observation age.

## agent.claude

When `agent.kind` is `claude`, Aiur rejects whitespace-only launcher commands after the tracker settings pass validation.

| Key | Type | Default | Controls | <!-- generated-reference:config-configuration-agent-04 -->
| --- | --- | --- | --- |
| `agent.claude.command` | string | `aiur-claude` | Command launching the backend; native questions require aiur-claude >= 1.3.0, and short MCP socket directory support requires >= 1.3.1. |
| `agent.claude.model` | string or nil | nil | Optional Claude model override. |
| `agent.claude.permission_mode` | string | `bypassPermissions` | Claude permission mode. |

The MCP socket directory override is set for local workers only. Its private, hashed runtime directory is not removed when a workspace is deleted; remote worker exports continue to use the sibling's default temporary directory.

## agent.codex

Codex settings belong under `agent.codex`; a legacy root-level `codex:` section is rejected with a migration hint rather than silently falling back to defaults.

| Key | Type | Default | Controls | <!-- generated-reference:config-configuration-agent-05 -->
| --- | --- | --- | --- |
| `agent.codex.approval_policy` | string or map | `untrusted` | Runtime policy: `untrusted`, `on-failure`, `on-request`, `granular`, or `never`. |
| `agent.codex.command` | string | `codex app-server` | Command launching the Codex app server. |
| `agent.codex.fast_mode` | boolean | false | Runs Codex threads on the Fast service tier (`priority`): quicker responses that spend more of the account's usage. Applies to new and resumed threads. A thread keeps its tier, so after turning this off a thread that ran fast stays fast until it starts a fresh thread. |
| `agent.codex.read_timeout_ms` | integer | 5000 | Codex app-server read timeout. |
| `agent.codex.reset_min_delay_seconds` | integer | 300 | Least wait before a resume when the Codex usage-limit text names a reset that already passed. |
| `agent.codex.reset_time_zone` | string or nil | nil | IANA zone for the reset time in Codex usage-limit text. Nil uses the daemon host's zone. For a remote `worker_host`, set the worker's zone: Aiur cannot read it. The numeric `resetsAt` needs no zone and wins when present. |
| `agent.codex.thrash_max_per_window` | integer | 6 | Rapid restart limit per window. |
| `agent.codex.thrash_window_seconds` | integer | 60 | Thrash-counting sliding window. |
| `agent.codex.thread_sandbox` | string | `workspace-write` | Thread sandbox mode. |
| `agent.codex.turn_sandbox_policy` | map or nil | nil | Explicit per-turn sandbox policy. For local `workspaceWrite`, `writableRoots` contains optional daemon-host extras; every entry must already exist and be writable. Invalid roots reject config load or reload with the key and path; a rejected reload keeps the last known good config. Aiur derives the current issue workspace and enabled shared GitHub budget root. Git checkouts also receive write access to their Git metadata and `.agents` directory so tracked skills links can be updated; `.codex` keeps its default protection. Configured extras are not forwarded to SSH workers. |

## Model discovery

Aiur ships a curated model list per backend (`Aiur.CodingAgent.backends/0`). Providers release models faster than that list is edited, so for OpenAI-compatible backends aiur also asks the provider's own catalogue endpoint which models it currently serves, and caches the answer.

Discovery **extends** the curated list without replacing registry-owned effort vocabularies, capabilities, family aliases, presentation, or `aiur init` choices, and curated metadata wins when an ID collides.

| Backend | Endpoint | Credential | Returns |
| --- | --- | --- | --- |
| `openrouter` | `GET https://openrouter.ai/api/v1/models` | none required (sent when `OPENROUTER_API_KEY` is set, so the request is attributed to your account) | identifiers, context window, **and pricing** |
| `deepseek` | `GET https://api.deepseek.com/models` | `DEEPSEEK_API_KEY` | identifiers only |
| `kimi` | `GET https://api.moonshot.ai/v1/models` | `MOONSHOT_API_KEY` | identifiers only |

`codex` and `claude` are not listed: they answer `model/list` over their own CLI transport, which `aiur init` already asks. Anthropic's `GET /v1/models` (`x-api-key`
plus `anthropic-version`) has an adapter for operators who point an OpenAI-compatible
backend straight at it; it returns identifiers and display names, no pricing.

### Cache, TTL, and cold start

| Property | Value |
| --- | --- |
| Location | `model-catalog.json`, beside the active workflow config and `model-usage.json` |
| TTL | 24 hours |
| Refresh trigger | Lazy and backgrounded; reading the usable model set schedules a refresh only when the cache is older than the TTL. |
| Cold offline start | the discovered set is empty and aiur uses exactly the curated list, i.e. it behaves as it did before discovery existed |
| Corrupt cache | treated as absent; falls back to the curated list |

Writes are atomic (temp file plus rename) and a concurrent refresh is a no-op rather than a duplicate request.

**Config validation never makes a network call.** Validation reads the cache and nothing else. An absent or stale cache means "cannot verify", and a model aiur cannot
verify is **accepted**, never rejected.

### Identifiers aiur refuses

Two classes of catalogue id are rejected at ingest, with the reason recorded in the
cache under `rejected`:

- **`reserved_routing_separator`**: an id containing `:`, such as
  `moonshotai/kimi-k2.7-code:batch`. Aiur routing values are `backend:model:effort`, so
  `openrouter:moonshotai/kimi-k2.7-code:batch` would parse `batch` as a reasoning
  effort. Pin such a variant only if and when aiur gains a way to escape the separator.
- **`unstable_identifier_prefix`**: an id starting with `~`, such as
  `~moonshotai/kimi-latest`, which OpenRouter uses for a non-canonical pointer rather
  than an addressable model.

### Pricing is advisory

| Pricing rule | Behavior |
| --- | --- |
| Fetched OpenRouter price | Recorded in the cache for comparison but never written into the curated price table. |
| Curated row | Always wins attribution. |
| Difference above 5% | Logs both numbers as price drift without letting vendor data rewrite reported spend. |

A discovered model with **no** curated price row is usable but visibly unpriced: its
usage reports unknown cost with an `unknown_price_model` coverage reason. It is never
costed at zero. A refresh logs how many discovered models are unpriced.

### Per-backend opt-out

| Key | Type | Default | Controls | <!-- generated-reference:config-configuration-agent-06 -->
| --- | --- | --- | --- |
| `agent.backend_configs.<backend>.model_discovery` | boolean | true | Set `false` to stop aiur asking this backend for its model list — the catalogue endpoint for an OpenAI-compatible backend, or the CLI's `model/list` for `codex` and `claude`. The curated list and any list already cached keep working; aiur just stops refreshing them. |

```yaml
agent:
  backend_configs:
    openrouter:
      model_discovery: false
```

## approved_work

A worker's prompt can list what is already approved for its ticket, its blockers and the tickets its body mentions.
It is refreshed on every turn and tells the worker to build on that work.

Trial it on chosen tickets first, then enable it for all of them:

```yaml
approved_work:
  trial_tickets: ["101", "102", "103"]
```

| Key | Type | Default | Controls | <!-- generated-reference:config-configuration-agent-approved-work -->
| --- | --- | --- | --- |
| `approved_work.enabled` | boolean | `false` | Adds approved PR heads, approved designs and answered Commands to every worker's prompt. |
| `approved_work.trial_tickets` | list of strings | `[]` | Ticket numbers that get the same prompt section while `approved_work.enabled` is `false`. |
