---
name: aiur-run-session
description: Match a local project shell or find a managed agent tab. Use the session action before opening or rejoining a terminal.
---

# Match a project shell

Use `/aiur-run session` for a local terminal. Verify the installed owner, version and action first. The V0 runtime launcher shares this name. Stop if you cannot identify Session Launcher (BO-65). This guide grants no terminal access.

1. **Verify the workspace.** Confirm the host instance and boot, OS user and project. Resolve links to the physical worktree root selected by Workspace Manager. A missing, unknown or mismatched root means `wrong_workspace`. Stop before creation.
2. **Select the authorized profile.** Match the approved shell profile and revision for this user, account and trust boundary. Keep private startup contents and credentials on the owner. Never silently substitute a default. Resolve ambiguous instances with Project Runtime and an unclear owner through authorized Fleet observations.
3. **Compare the tuple** `(host, user, project, canonicalRoot, profile)` within that private boundary. Use the recorded launch root even after a directory change. Names, prefixes and current directories cannot identify a shell.
4. **Check the exact target.** Require one live match on the owner's private server. Verify the server incarnation and native session, window and pane IDs against the original binding. Recheck permission and identity immediately before attachment. Never attach by name on failure.

| Evidence | Decision |
| --- | --- |
| No matching return target, dead pane, changed server or reused name with different IDs | `stale`. Leave any replacement untouched. |
| Multiple matches, missing fields even on exit zero, unavailable profile, remote host or platform without a safe private manager | `unsupported`. Do not open a substitute. |
| Confirmed absence on an authorized new open | Serialize lookup and detached creation on the owner. Capture and verify IDs. Concurrent callers reuse the winner. |
| Lost create reply | Reconcile the original request before retrying. Hold while uncertain. Reserve `create_failed` for confirmed failure. |

Keep the verified window ID in the owner’s private binding. For `openShell`, report `serverInstance`, `sessionId`, `paneId`, `created` and a display-only `attachHint`. Only a verified new shell sets `created=true`. Foreground (`attach`) joins from this client. Background (`background`) returns without attaching. Presentation never changes the match or detaches another client.

## Check two worktrees named app

Use these simulated live targets under one private test directory. Host `studio-boot7`, user `rin` and project `orbit` are fixed. The directory link `alias` points to `team one`.

| Launch root | Profile | Server | Session | Window | Pane |
| --- | --- | --- | --- | --- | --- |
| `team one/app` | `dev-3` | `s7` | `$4` | `@8` | `%11` |
| `team two/app` | `dev-3` | `s7` | `$5` | `@9` | `%12` |
| `team one/app` | `review-1` | `s7` | `$6` | `@10` | `%13` |

Request `alias/app` with `dev-3` in the background, then attach at `team one/app`. Both select `%11` with `created=false`. Changing only the profile selects `%13`. The other worktree keeps `%12`. Missing `gone/app` creates nothing. After a restart at `s8`, the old receipt is stale even with identical numbers.

## Keep managed agents separate

Runner owns admission, launch, cancellation and recovery. A surviving shell cannot establish worker health.

A private scratch helper has no managed tab. Use the parent’s existing delegation policy. If an operator must be able to address the worker, require the managed path.

- **Choose before launch.** Require detached input, output and supervision. With `layout=tabs`, use one managed tmux session per project and trust boundary. Bind the owner instance and boot, user, repository, account and isolation. Require equivalent visibility and control across reachable panes. Protect the private server and socket from untrusted children. Isolate different trust levels at the OS boundary or decline.
- **Reserve once.** Only `agentTab` with `prepare` can allocate for an admitted attempt. Serialize allocation on the owner. Recheck grants and capacity. Bind the opaque tab reference to group, launch root, profile, run, attempt, child, generation, native IDs and worker. Reuse an identical reservation, reject changed intent and reconcile lost replies with Runner.
- **Try two attempts.** In one checkout, X and Y share managed session `$20` with named tmux windows `orbit-42-audio-x7` (`@30`, `%40`) and `orbit-42-test-y2` (`@31`, `%41`). No new OS windows. Repeating X returns its original tab. Use public display aliases of up to 48 ASCII letters, digits and hyphens. Labels grant no control.
- **Return safely.** Require the stored reference and current grants for each action. Focus only the original live worker. Offer passive viewing only if enforced throughout. Never expose the socket. Detach only this client. Retire only an owned, finished, unoccupied tab after saving the result and checking for surviving processes or user panes.
- **Respect limits.** At `max_tabs`, never evict active work or open spillover windows. With a full group, layout off, missing tmux or unsafe detachment, use a qualified native route only if it preserves lifetime, identity, permissions, cancellation, history, messaging and review. Disclose a missing optional view. If no route satisfies every required capability, wait or report `unsupported`. Never relaunch from a lookup.
