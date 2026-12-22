# Keep local agents in one terminal

**V1 proposal.** Close the terminal at lunch. From a second machine, look up the ticket, see which gateway owns the run and return to the original agent on that host. Closing a terminal client should leave an eligible worker running. Host shutdown, logout policy, server loss and provider exit can still stop it.

## Managed agents

[Runner](../components/BO-01.md) owns the attempt, launch and recovery. [Session Launcher](../components/BO-65.md) can give a local interactive attempt a durable terminal. The [lead](DELEGATION.md#choose-a-worker) checks the caller’s needs before choosing a route.

| Need | Default when supported |
| --- | --- |
| Keep a local interactive agent reachable | Start detached on the owning gateway. Use one managed tmux session per project and trust boundary. Each attempt gets a named tmux **window**, the logical tab inside the same terminal. The primary pane runs that agent. Optional splits stay within its scope. Never pop up an OS window per agent. |
| Open a general project shell | Keep `openShell` separate. Requests for the same host, user, project, canonical root and profile can reuse one shell. Two different agent attempts in that checkout still get different tabs. |
| Delegate without an interactive terminal | Prefer an eligible native child, background job, headless run or hosted session. No tmux, gateway enrollment or [TUI](PRIORITIES.md#tui-comes-last) prerequisite for independent runs. |

**Choose before starting.** Require a detached lifetime independent of the invoking terminal, including the provider’s input, output and supervisor. Verify the same identity, permissions, cancellation, history, messaging and review needs on any alternative. If tmux is absent, the tab limit is reached or the host ties work to a client, use another approved route only if it still satisfies the caller. Surface any missing optional view. Wait or report unsupported for a required one. A shell alone grants no new capability.

### One tab per attempt

1. **Scope the group.** Bind the owning host or gateway instance and boot, local user, repository, project, account and isolation boundary. Group only tabs with equivalent visibility and control grants. Use a private server and socket per trust boundary, inaccessible to untrusted child processes. A tmux session provides organization only. Isolate different trust levels at the OS boundary or decline. A standalone local host can supply its own identity.
2. **Reserve before create.** Use Runner’s admitted attempt and generation. Serialize group creation and tab allocation on the owner. Recheck identity, grant and capacity inside that decision. A repeated request returns the original binding. Reject changed intent. After a lost create reply, reconcile the original reservation before any retry. tmux window names can repeat.
3. **Record the binding.** Store an opaque tab reference with the attempt. Bind the group, canonical launch root and profile, run, attempt, child if any, generation, server instance, native session, window and pane IDs and the worker identity. Capture the native IDs at creation. Check the original launch root independently of a later change of directory. A pane that merely contains a shell cannot prove the worker survived.
4. **Bound the layout.** `session_launcher.layout` defaults to `tabs` on eligible hosts. Use `off` to keep the provider’s qualified route. A `max_tabs` value of 8 limits managed tabs per group independently of scheduling limits. At the ceiling reuse the same attempt or retire eligible completed tabs first. Never evict active work, open spillover windows or silently split agents into other tabs. No extra process registry.

## Find a session

Use a short display label such as `orbit-42-audio-k7p3` from approved project alias, ticket or task alias, role and attempt suffix. Keep ASCII letters, digits and hyphens, cap at 48 characters, reserve space for the suffix and substitute safe aliases for private fields. Never interpolate untrusted text into shell commands or tmux formats. Exclude prompts, titles, paths and credentials. Renames and collisions are harmless to identity.

- **On this machine** use the verified local session list or the Runner attempt. Focus the existing tab in the current client when safe. Preserve other clients’ selection or offer an explicit attach hint.
- **Across gateways** filter authorized [Fleet](../components/BO-39.md) observations by gateway, project, ticket, role or attempt. Show the label, owning gateway, attempt, last update and attachment availability. Keep children distinct. Merge mirrors by scoped attempt only. An offline report stays dated. Discovery neither starts work nor grants access.
- **Return to the owner** through an already authorized connection. [Gateway](../components/BO-38.md) checks current instance, boot, grant and generation for each supported operation. Only the owning host can resolve an opaque join reference. If it cannot be reached, show saved progress and the owner. Never attach to a lookalike on the caller’s machine.

## Reconnect and cleanup

**Check again at use.** Revalidate the complete binding before any action. Require a live matching worker for focus and a verified final record for retirement. Client disconnect must always be possible. Reject stale, incomplete or ambiguous evidence. Names, indexes, screen text and PIDs alone cannot select a target. A changed server, reused pane or missing observation means recover through [Runner](CLOUD.md#recovery) or show unknown. Never relaunch from a lookup.

**Separate permissions.** Listing, reading [history](../components/BO-51.md), watching and interactive control need independent authority. Check every reachable pane and session. Offer a passive view only when enforced throughout. Never expose the owner’s socket to a viewer. Keep the saved view when safe focus is unavailable. [Agent messages](CLOUD.md#one-message-one-route) use a bound input operation. No generic keystroke injection or terminal echo as proof of receipt.

**Detach only this client.** Closing the app or SSH connection leaves the job and other clients alone. A deliberate stop goes through Runner. Pane exit alone proves neither completion nor cancellation. Preserve exit evidence and the final run record outside tmux. Retire only verified finished, unoccupied Aiur tabs after recording the outcome and checking for surviving processes or user panes. Clean up an empty group only if Aiur owns all of it. Leave uncertain, shared or replaced targets untouched.

## Evidence and limits

- The [shell study](../../studies/shell/selection.md) demonstrated prefix matches and successful commands returning empty identity fields. Keep exact checks even on exit zero. Its local shell measurements do not establish supervised agent recovery.
- The [existing launcher skill](https://github.com/its-everdred/skills/blob/94365751c0c23dd481dabcfb1bfe4b0df3731ac2/new/scripts/new-chat.sh#L141-L148) illustrates capture of a native target. Retain identity checks and avoid assumptions about the terminal app or provider.
- [tmux concepts](https://github.com/tmux/tmux/wiki/Getting-Started) distinguish clients, sessions, windows and panes. Verify the installed server and hosting policy during implementation. The linked ticket cases use supplied evidence only.
