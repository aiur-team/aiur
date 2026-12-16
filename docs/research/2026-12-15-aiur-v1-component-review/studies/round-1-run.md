[Study index](README.md) · Round 1 · 6 briefs · Research draft, 15 December 2026

# Where does a run end?

**BO-01 Agent Runner leads this study.** An agent exits cleanly and its parent disappears before the promised file arrives. Which record survives?

**Return one shared result.** A run fixture with separate exit, delivery and verification outcomes. Use the same fixture to compare direct delegation and a standalone child.

**Compare** · [OpenHands](alternatives.md#hands) · [Gas City](alternatives.md#city) · [Stripe Minions](alternatives.md#stripe)

The first method is primary. Other methods are checks. Peers share a question. Only the integration plan sets build prerequisites. The observations below describe the cited snapshots. The checks are proposed, and availability and performance remain unverified.

| Brief | Component | Lead method |
| --- | --- | --- |
| [BO-01](#bo-01) | Agent Runner | Define fresh scope |
| [BO-13](#bo-13) | Agent Sandbox | Settle interfaces |
| [BO-20](#bo-20) | Capability Routing | Measure against native |
| [BO-26](#bo-26) | Workspace Manager | Trace existing behavior |
| [BO-27](#bo-27) | Workspace Prewarming | Measure against native |
| [BO-65](#bo-65) | Session Launcher | Trace existing behavior |

## BO-01

**Agent Runner** · Define fresh scope · Trace existing behavior · Settle interfaces · Measure against native

Where can we cut the Issue and lease requirement? Recover a child after its caller dies and distinguish exit zero from delivered work.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_runner.ex#L22-L41) · The reviewed runner accepts an Issue and checks the ticket lease before entering its execution path.

**Failure to test** · Disconnect after a worker exits successfully without delivering its promised file. Recover the exit record and leave delivery unverified.

**Direct alternative** · Use native delegation when it returns equivalent terminal evidence and honors the requested limits. Keep the cross-model adapter for uncovered pairs.

**Peers** · [BO-13](round-1-run.md#bo-13), [BO-20](round-1-run.md#bo-20), [BO-31](round-1-learn.md#bo-31), [BO-50](round-2-deliver.md#bo-50)

**Compare** · [OpenHands](alternatives.md#hands) · [Gas City](alternatives.md#city)

## BO-13

**Agent Sandbox** · Settle interfaces · Measure against native

What does a provider actually guarantee beyond a clean checkout? Define the refusal when requested resource or isolation limits are unavailable.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_resource_guard.ex#L291-L306) · The reviewed resource guard trims selected load-generating descendants, which alone cannot establish whole-worker isolation.

**Failure to test** · Request identical isolation on local and remote hosts and verify that any unsupported host refuses before launching a worker.

**Direct alternative** · Use the provider’s sandbox directly when its actual isolation and enforced limits meet the request. Decline unsupported execution.

**Peers** · [BO-01](round-1-run.md#bo-01), [BO-26](round-1-run.md#bo-26), [BO-28](round-2-fleet.md#bo-28), [BO-37](round-2-fleet.md#bo-37)

**Compare** · [Open SWE](alternatives.md#sweagent) · [OpenSandbox and Agent Sandbox](alternatives.md#sandbox) · [OpenInspect](alternatives.md#inspect)

## BO-20

**Capability Routing** · Measure against native · Settle interfaces

Try native, unavailable and unknown delivery on the same task. Which proof permits a fallback without sending twice?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/listener.ex#L55-L60) · The listener contract distinguished an unknown send outcome from a timeout where the message was never queued.

**Failure to test** · Delay a native message receipt and verify the skill checks delivery before suggesting any resend through Shared Chat.

**Direct alternative** · Reuse native tool discovery when it reports the actual session and permissions. Remove capability guesses when direct checks are available.

**Peers** · [BO-01](round-1-run.md#bo-01), [BO-49](round-2-deliver.md#bo-49), [BO-50](round-2-deliver.md#bo-50), [BO-63](round-2-skill.md#bo-63)

**Compare** · [OpenHands](alternatives.md#hands) · [Gas Town](alternatives.md#town)

**Prior skills** · [artifact-bridge](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-bridge/SKILL.md) · [artifact-sync](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-sync/SKILL.md) · [new](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/new/SKILL.md) · [move-chat](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/move-chat/SKILL.md) · [switch-login](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/switch-login/SKILL.md)

## BO-26

**Workspace Manager** · Trace existing behavior · Measure against native

Compare a clean worktree and a copy of a warm base at a pinned revision. Confirm cleanup after interruption leaves the sibling workspace unchanged.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/workspace/provisioner/bootstrap.ex#L297-L325) · The provisioner records a failed attempt to copy the warm base and falls back to creating the workspace.

**Failure to test** · Corrupt a warm copy, then confirm the fresh checkout uses the requested revision and leaves a neighboring worker untouched.

**Direct alternative** · Use native worktrees or isolated provider checkouts when each has the requested revision, independent edits and reliable cleanup.

**Peers** · [BO-13](round-1-run.md#bo-13), [BO-27](round-1-run.md#bo-27), [BO-37](round-2-fleet.md#bo-37)

**Compare** · [Symphony](alternatives.md#sym) · [Open SWE](alternatives.md#sweagent)

## BO-27

**Workspace Prewarming** · Measure against native · Trace existing behavior

Measure parallel cold starts against a prebuilt main snapshot. Change the lockfile and confirm invalidation before counting savings.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/repo_base.ex#L160-L175) · RepoBase runs its build check after preparing the base and emits ready only when the refresh succeeds.

**Failure to test** · Start sixteen workers at one revision, change the toolchain for one, and verify only compatible workers share the build.

**Direct alternative** · Skip prewarming on hosts whose own caches match cold and parallel startup goals without stale output or CPU spikes.

**Peers** · [BO-26](round-1-run.md#bo-26), [BO-28](round-2-fleet.md#bo-28), [BO-37](round-2-fleet.md#bo-37)

**Compare** · [Stripe Minions](alternatives.md#stripe)

## BO-65

**Session Launcher** · Trace existing behavior · Test a skill first

Reconnect after a terminal closes. Which session identifiers can travel and when must the caller admit a session cannot resume?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packaging/npm/aiur-cli/libexec/engine/session.sh#L72-L117) · The launcher checks tmux session survival separately from the optional control process readiness probe.

**Failure to test** · Start the same project twice concurrently without a daemon, detach both clients and verify one reusable terminal remains.

**Direct alternative** · Prefer native session creation and reattachment when reconnecting finds the same process in the intended workspace.

**Peers** · [BO-01](round-1-run.md#bo-01), [BO-20](round-1-run.md#bo-20), [BO-51](round-2-deliver.md#bo-51)

**Compare** · [OpenInspect](alternatives.md#inspect)

**Prior skills** · [new](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/new/SKILL.md) · [move-chat](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/move-chat/SKILL.md) · [switch-login](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/switch-login/SKILL.md)
