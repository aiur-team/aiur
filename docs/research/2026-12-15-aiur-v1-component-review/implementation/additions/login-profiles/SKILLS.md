# Claude Code login skills and scripts

[Model Registry](../../components/BO-24.md) | [Login Profiles](../../components/BO-79.md) | [Account checks](CONTRACT.md) | [Research](RESEARCH.md)

**Proposed V1 bundle.** Start at [`/aiur-login`](skills/aiur-login/SKILL.md) or jump to one action. These files are drafts for review. Opening one installs nothing. No private settings, sign-in data or upstream launchers ship here.

| What the person needs | Draft procedure | Original |
| --- | --- | --- |
| Add a second Claude.ai login on this computer | [`/setup-switch-login`](skills/setup-switch-login/SKILL.md) | [Upstream](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/setup-switch-login/SKILL.md) |
| Start a fresh chat using either account | [`/new`](skills/new/SKILL.md) | [Upstream](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/new/SKILL.md) |
| Continue one task on another account | [`/switch-login`](skills/switch-login/SKILL.md) | [Upstream](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/switch-login/SKILL.md) |
| Read or change a named page on one login | [`/artifact-bridge`](skills/artifact-bridge/SKILL.md) | [Upstream](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/artifact-bridge/SKILL.md) |
| Copy one page between accounts | [`/artifact-sync`](skills/artifact-sync/SKILL.md) | [Upstream](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/artifact-sync/SKILL.md) |

A user can request any action directly. Keep only the matching guidance in context. A package may expose the five familiar names when available. **Never replace a built-in or installed command.** Where names conflict, keep the existing command and select the action through the `/aiur-login` router. A package installer must preserve these links or embed their small relevant checks. Never make an installed skill depend on a research checkout.

## What to reuse

The [source revision](https://github.com/its-everdred/skills/tree/94365751c0c23dd481dabcfb1bfe4b0df3731ac2) is pinned at `94365751c0c23dd481dabcfb1bfe4b0df3731ac2`. Behavior and test cases are references. Retain the [MIT license](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/LICENSE) and attribution with any future source reuse.

| Original file | First implementation decision |
| --- | --- |
| [Setup guide](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/switch-login/README.md) and [setup.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/switch-login/scripts/setup.sh) | Preserve preflight, conflict reporting, a local name and repeatable setup. Omit shared history and silent edits to startup files. Upstream needs Bash 4.4 or newer. The portable Node path must work without a shell upgrade. |
| [claude-login.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/switch-login/claude-login.sh) and [claude-login.zsh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/switch-login/claude-login.zsh) | Keep optional `claude2` and `claude-NAME` shortcuts. The Zsh file delegates to one wrapper. Do not intercept the native command or implement a second switch mechanism in shell. |
| [setup-test.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/switch-login/scripts/setup-test.sh) | Adapt clean-home, conflict, rerun and alias cases. Check the final environment using a fake client. Preserve independent provider files. |
| [new-chat.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/new/scripts/new-chat.sh) | Keep folder, selected login and per-chat Remote Control choice. Require current permission and trust checks. Offer manual launch without a multiplexer. |
| [convo-name.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/new/scripts/convo-name.sh) and [claudes.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/new/scripts/claudes.sh) | Optional naming and terminal layouts belong to [Session Launcher](../../components/BO-65.md). Keep machine labels, saved command lists and workstation assumptions outside the package. |
| [switch.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/switch-login/scripts/switch.sh) | Preserve the source while the user tests the destination. Require fresh proof before closing. No process termination based on stale metadata. |
| [claim-owner.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/switch-login/scripts/claim-owner.sh) | Exclude. A profile choice grants no authority to change provider session ownership. Offer a fresh conversation with an approved summary if a permitted fork is unavailable. |

## Artifact routes

Both routes are available for discovery from Login Profiles. [Artifact Bridge](../../components/BO-63.md#interfaces) owns the operation. A user who just opens a new chat needs neither. A user copying an artifact never has to move the active chat. Follow the [per-side checks](CONTRACT.md#artifact-actions).

| Original file | First implementation decision |
| --- | --- |
| [artifact-bridge-lib.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/artifact-bridge/scripts/artifact-bridge-lib.sh) | Select a verified login per operation. Never let an untrusted project redirect which helper runs. |
| [artifact-bridge.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/artifact-bridge/scripts/artifact-bridge.sh) | Keep one scoped action and minimal output. Reject denied access. Direct authorized service access takes priority. |
| [artifact-sync.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/artifact-sync/scripts/artifact-sync.sh) | Separate read and write. Require explicit cross-account approval. Treat create and conditional update as distinct operations. |
| [artifact-sync-test.sh](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/artifact-sync/scripts/artifact-sync-test.sh) | Keep the fake bridge, target routing and same-directory failure. Add physical aliases, same effective identities, stale bindings and a lost write reply. |

A transfer request never allows a delete or a background mirror. Keep trust decisions in the bridge even if a different provider supplies a future login adapter.

## Offline checks

From the V1 root on Node 24 and Bash 4.4+ run the following with synthetic inputs only.

```sh
P=docs/research/2026-12-15-aiur-v1-component-review/implementation/additions/login-profiles
env -i PATH="$PATH" bash "$P/scripts/check-profiles.sh"
node --test "$P/scripts/check-handoff.mjs" checks/login-profiles.test.mjs
node docs/v1.mts login-profiles
```

- [Child environments](scripts/check-profiles.sh) checks an absent default override, an exact named path with spaces, an unchanged parent and two aliases for one directory.
- [Decision examples](scripts/check-handoff.mjs) exercise stale sign-ins, a missing reply, explicit close, a separate write grant, a conflicting version and uncertain retries. They are review examples. No provider integration has passed.
- [Discovery checks](https://github.com/aiur-team/aiur/blob/v1/checks/login-profiles.test.mjs) protect the proposed five actions, single capability and local briefs. They apply in the independent V1 checkout.

**Observed on 20 December 2026.** In a temporary home the upstream stub passed its routing test. A second run used a directory and a symlink to it as the two account inputs. The stub received both a read and a write for the same physical directory. Reproduce with the pinned sync script, its library and a local stub that records the selected directory, returns a dummy page for reads and a constant for writes. Omit any real bridge. Expect V1 to reject that case before reading the page. Even separate directories need a distinct-account check.

No live Claude session, artifact service, login flow, account switch or production helper ran. A future adapter still needs an approved test on each supported host.
