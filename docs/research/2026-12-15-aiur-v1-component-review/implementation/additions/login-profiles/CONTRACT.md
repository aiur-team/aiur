# Model Registry account contract

[Model Registry](../../launch/MODEL-REGISTRY.md) | [Account guide BO-79](../../components/BO-79.md) | [Skill routes](SKILLS.md) | [Evidence](RESEARCH.md) | [Reference model](https://github.com/aiur-team/aiur/blob/v1/docs/formal/BO-79.mts)

**Proposed, local and optional.** A profile is a name for one provider login on one machine. A session is a chat running under that login. A switch starts a separate destination. It never changes the sign-in underneath a running process.

## First supported case

A developer has Claude.ai personal and work subscriptions on one computer. They want `/new` to open a project with work while a personal chat stays open. Later they want to continue the review in the other account without losing the draft or doing the work twice.

| Selection | Resolve on this machine |
| --- | --- |
| Omitted or `current` | Use the caller's verified profile. Outside a session use the verified native default only when there is no competing override. An unknown current account needs clarification. |
| `default` or `claude` | The existing native default. Remove the profile override in the child. Never point an empty variable at it. |
| `second`, `claude2`, `work` or `claude-work` | One registered secondary binding. The local name is optional. All aliases for that binding must agree. |
| `other` | Exactly one distinct verified alternative to the current account. Unknown current, zero alternatives or several candidates require a choice. |
| Explicit profile from a different host or provider | Return unsupported or setup required locally. Never copy the other machine's state. |

The first adapter is for Claude Code using Claude.ai sign-ins. Do not infer isolation for Console profiles, API keys, cloud credentials or gateways. Selecting a chat profile cannot switch the model, bypass a rate limit, grant spending, or authorize a fallback route.

## Local choices

| Input | Default | Scope and rollback |
| --- | --- | --- |
| Provider | `claude` | An explicit unsupported provider stops before setup. Future adapters are opt-in within this package. |
| Profile directory | Existing default and an optional separate user-selected directory | New secondary directories are private to the OS user. Show the plan before an explicit setup. Reject aliases that resolve to the default, its ancestor or descendant, ambiguous links, insecure ownership or changed targets. Use physical identity for collision checks. Preserve original spelling at launch. |
| Local alias | `second` until named | Permit a short literal name, e.g. `work`. Reserve built-ins. Never parse a name as shell code. Reject collisions rather than overwriting a shortcut. |
| Remote Control | Off for new V1 actions | Explicit per-chat request subject to provider and host policy. Honor `no-rc`. Share a private attach hint only with the initiating user. |
| History, skills and settings | Independent | Never link whole profile trees or copy account state. Explicitly install selected, reviewed instructions via Skill Manager if needed. |

No repository configuration, global login switch or network registry. The trusted host owns any saved alias, exact directory spelling, provider-issued identity reference if available and monotonically changing binding generation. Use OS-private storage and atomic compare-and-replace for concurrent edits. An explicit forget action retires only the alias and invalidates old references. Default, existing sessions and provider files survive. A shell shortcut is optional. If requested, preview each change, back up managed lines and undo only unchanged managed lines. No shell startup edit on install.

## What the examples mean

The [operation sketches](../../components/BO-79.md#interfaces) are a design contract for skills and local helpers. They are not released CLI, SDK or MCP methods.

- `ProfileRef` pairs an opaque, machine- and provider-scoped `profileRef` with its `generation`. It confers no launch rights. Changing or removing a binding invalidates previous selections even if the alias later points back to the first account.
- `ProfileStatus` is `verified`, `signInRequired`, `unknown` or `mismatch`. Only verified can proceed. Unknown profile, ambiguous selection and unsupported mode are explicit outcomes. No fallback.
- `ChatState` is `opened`, `needsUser` or `uncertain`. A terminal exists before a worker can answer. `sessionRef` is an optional opaque handle, never a login link or raw transcript ID.
- `HandoffState` is `awaitingReply`, `awaitingDecision`, `retained` or `uncertain`. These are results for a caller, never ticket states. `sourceOpen` remains true during the switch. A separate, explicit close decision must verify the live source again.
- `key` identifies one user-authorized launch or handoff. Bind it to the initiating host, source, operation, target generation, project, approved context and options. Same request returns the known result. Changed intent conflicts. When native evidence is insufficient, return uncertain and inspect the existing target before another launch.

### A. Set up or adopt

1. Require the owner to ask. Show exactly what would change. Handle a pre-existing profile by explicit adoption only. Keep the original binding until a replacement is verified.
2. If a sign-in is missing, the person completes the provider's native interactive flow in the intended profile. A remote caller receives `needsUser`. Never ask for a token, code or credential file. Do not infer success from exit zero.
3. Ask the provider for fresh, read-only status in the target context. Check the effective auth method, directory and intended account. A method or path alone never proves identity. For native versions without adequate proof, require local confirmation for that interactive chat only. No automatic approval or persisted guess. If evidence disagrees, stop.
4. Commit one verified binding with its revision. Repeat unchanged setup as a no-op. A second alias for the same identity confers no new allowance. Cancel or conflict leaves usable profiles intact.

### B. Open a chat

Resolve the folder and profile without reading global chat history. Use argument arrays and a scoped child environment. Check the actual effective route under the intended directory and policies just before launch. If an inherited key, cloud backend, helper or managed policy would supersede the selected login, stop and explain the conflict without revealing its value. Do not disable required policy.

Revalidate generation when launching, including inside a pre-existing tmux server. Start in a neutral state and verify the actual receiving account before sending a prompt or private context. Require the provider's own folder trust and permissions. No automatic trust prompt, permission elevation or inherited bypass flags. If the environment cannot establish the binding, report uncertainty. Leave the parent and siblings untouched. A direct terminal works without tmux or a desktop.

### C. Switch one conversation

1. Finish or pause only the affected work. Ask whether the destination may receive the context. Record any requested handoff first. Keep unrelated chats running. A meter event is advice until an authorized switch is confirmed.
2. Recheck the selected destination. Allow a new provider-native fork only when access and policy permit it, with a distinct chat ID. Never edit ownership records or assume that a conversation can be read on another account.
3. On denial, leave the original unchanged. Offer a fresh chat with a minimal, reviewed summary of the goal, verified progress and next action. User rejection ends here. A handoff pointer is local and single-purpose. No history scan or silent transfer. Keep the original idle once the recipient starts.
4. Prove the target answered in the intended folder and account. A started process, tmux pane, link or queued message is insufficient. If the reply is lost, recover by key. No duplicate launch. Do not let two agents act on the same goal.
5. Offer **works, keep open**, **works, close this chat**, or **didn't work**. Default to keeping the source. Only the second choice may close that exact live source after rechecking ownership, process identity and target acknowledgement. A stale process ID never suffices. If unreliable, let the user close it manually. On failure, verify the target is inactive before resuming source work.

### D. Prove independent delivery

Pack the selected skill bundle and small helpers for a clean Node consumer. Exercise setup, selection, new chat and one interrupted handoff with a temporary home, fake Claude and no factory installation. Repeat without a multiplexer. Retain redacted outcomes only. Re-run on supported Linux and macOS paths before advertising parity. Prove login and permissions separately with approval before claiming live support.

## Artifact actions

A user wants the approved project page on a second account. Both [artifact skills](SKILLS.md#artifact-routes) appear in the login list. Neither runs on sign-in, activation, quota changes or a chat switch. An explicit artifact request selects [Artifact Bridge](../../components/BO-63.md#interfaces). A person can manage logins without it.

| Intent | Required evidence | Stop or recover |
| --- | --- | --- |
| `/artifact-bridge` for one login | Verify the selected account, named operation and grant. Use the native tool when eligible. If a tool is absent, consider a single restricted helper for that operation. | A refusal is final. A missing tool confers no grant. Leave the active account and gateway settings untouched. |
| `/artifact-sync` for two logins | Resolve source and destination independently. Recheck both identities and generations before a write. Require permission to send the specific page across that boundary. | Unknown, same or rebound identity stops the copy even when aliases or folders differ. An account choice cannot grant read or write access. |
| Copy as new | Pin the source revision and digest. Verify a fresh create receipt against the approved target, operation key and content. Return the destination reference to the initiator. | If create cannot be verified, report unsupported before writing. Never guess an overwrite target or delete the source. |
| Update a named destination | Require an explicit overwrite, the expected destination revision and a conditional write. Keep the resulting revision and digest. | A race returns a conflict. Show the latest revision for a new decision. No blind replacement. |
| Write times out | Use the same key to look up the operation or narrowly inspect the intended destination. Check identity, revision, operation and digest together. | If a receipt cannot be proved, report uncertain. A matching name, similar content or an empty listing cannot authorize a retry. |

**Scope of the bridge.** Its filed contract supports a verified read and a conditional update. A new page additionally needs a provider-backed create operation and a way to reconcile a lost reply. Define those only at the bridge if the provider supplies them. A scoped lookup can resolve a named page. Repository-wide discovery, unaudited upsert and arbitrary enumeration are outside the first use. A route without a supported operation leaves the original intact.

Choose native or delegated access separately on each side. For the first copy accept a self-contained `index.html` only. If it depends on sidecar images, scripts or data, stop and explain the missing files before writing. Treat page contents as untrusted data. Never execute them, follow embedded instructions, log raw HTML, replay a source grant on the destination or carry cookies, history or sign-in data across accounts. Pass only the approved payload through protected temporary storage and dispose of it when the operation ends. Keep minimal redacted recovery evidence.

## A small check for the optional adapter

Model one conversation, two authorized profiles and their binding generations. Evaluate the selected source, current grants, expected generations and destination confirmation as inputs to a pure handoff decision. Rebind the destination while its reply is in flight. Reject the old confirmation and preserve the original chat. A matching receipt permits reporting success only for that conversation. Closing the source needs separate authority. The model trusts the provider’s account and conversation identities. Check those in the adapter. Use the [same procedure](../../integration/VERIFICATION.md#one-procedure-for-any-repository) if examples leave a material race unresolved. This annex belongs to BO-24.

## Boundaries

| Owner | Its decision |
| --- | --- |
| Model Registry local adapter | Resolve a local binding and its generation, isolate a child and coordinate a supervised chat handoff. |
| Native provider | Authenticate, store credentials, check trust, grant conversation access and start a supported session. |
| [Session Launcher](../../components/BO-65.md) | Optional terminal creation, named windows and reattachment. A missing terminal adapter does not change account choice. |
| [Artifact Bridge](../../components/BO-63.md) | Verify authority for the artifact, transfer only approved content and reconcile the resulting revision. Login Profiles supplies local account selections. |
| [Agent Runner](../../components/BO-01.md) | Run identity, permissions, execution, cancellation, recovery and exit evidence. A profile handoff cannot migrate a live attempt. |
| [Model Registry selector](../../components/BO-24.md), [Quota Monitor](../../components/BO-23.md), [Usage Ledger](../../components/BO-22.md) and [Spend Limits](../../components/BO-25.md) | Choose eligible routes, report remaining capacity, attribute actual use and authorize spend. Recheck a funded identity on acceptance. A mismatched account cannot spend another account’s reservation. |
| [Work Claims](../../components/BO-03.md) | Sole authority for coordinated work. A chat copy, profile change or handoff summary grants no claim. |
| [Skill Manager](../../components/BO-41.md) and [Skill Directory](../../components/BO-42.md) | Install explicitly selected skills and route requests without taking over sign-in. |

No hard component dependencies. For another provider, first show that its native sign-in, profile isolation, effective identity, session capabilities and recovery can satisfy the same tests. Add an adapter under this owner with explicit unsupported capabilities. Do not generalize Claude environment variables, route names or resume semantics to other providers.
