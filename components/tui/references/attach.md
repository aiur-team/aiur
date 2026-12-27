# Keep the worker running

Leave the [saved order](../SKILL.md#find-and-mark-the-ticket) open in its original pane. Keep the mark with the account, revision `r7` and full key `repo-a/42`. Use a separate terminal for an explicit `/aiur-run tui` request with `intent=focus`. A saved row or a pane label cannot grant access.

## Ask the owner before focus

Have the [session owner](../../session-launcher/SKILL.md#keep-managed-agents-separate) resolve the original tab reference. Never open, prepare, resume or replace a session to inspect it.

1. Check current watch permission for the account and every reachable pane and session. Require the original local host instance and boot, OS user, project, repository, group, physical launch root and profile revision. Match the server incarnation and native session, window and pane IDs. Require Runner to confirm the original run, attempt, child, generation and worker are live and awake. A PID or a live shell alone proves neither.
2. Keep the saved view on any failure. Return `ambiguousSession` for multiple matches and `unsupportedAttach` for a writable-only provider, automatic resume or uncertain enforcement. Decline missing, stale or suspended targets. A pane number reused on another server gets no input.
3. Require passive access throughout. The owner must serialize the check and focus with replacement, and close the view before any change of identity or access. If this viewer already has the same verified read-only client, recheck the binding and focus its terminal locally. Skip the new connection below.

## Inspect one existing tmux tab

These Bash fragments are for the trusted owner on tmux 3.5a, outside tmux. Never expose the socket, owner shell or control commands to the viewer. Use the [private server conventions](../../session-launcher/references/tmux.md#open-one-project-shell) with the original verified UTF-8 locale, absolute `tmux_bin`, private `socket` unique to this server start and sanitized environment. Decline a changed or unavailable locale. Under the C locale, `Zoë one` can appear as `Zo_ one`.

Use the saved `sid`, `wid`, `pane`, pane process `pid` and physical session launch directory `root`. Check the worker's launch root separately if it differs.

This example requires a detached, ungrouped session and one pane in an unlinked target window. Sibling tabs can remain. Require a trusted configuration with no hooks, focus events or attach, resize or detach behavior that could affect work. Detaching the last client must leave the session alive.

Even with `-r`, the only attached client can resize a worker and send it `SIGWINCH`. Require an existing `window-size manual` on every tab of this private server, including siblings. Check each effective setting because a tab can override the default. Keep the window list and settings stable throughout the visit. If the owner cannot verify this, return `unsupportedAttach`. Never change sizing to make attachment possible.

Check the existing key bindings first. Even a read-only client can use `switch-client` and `detach-client` bindings. Permit only this client's detach, here Ctrl-b then d. Default bindings include session switching. If the owner cannot enforce this restriction, return `unsupportedAttach` without changing the server. Passing `-f /dev/null` cannot reset it.

```bash
tm=( "$tmux_bin" -S "$socket" -f /dev/null )
fields='#{session_id}|#{window_id}|#{pane_id}|#{pane_pid}|#{pane_dead}|#{session_path}'
fields+='|#{window_panes}|#{window_linked}|#{session_grouped}|#{session_attached}'
## Check the original detached target without starting a server.
same_detached_tab() {
  local row charmap tabs tab found=no
  charmap=$(locale charmap 2>/dev/null) &&
    [[ $charmap == UTF-8 && $tmux_bin == /* && -x $tmux_bin && $socket == /* && -S $socket &&
       $sid =~ ^\$[0-9]+$ && $wid =~ ^@[0-9]+$ && $pane =~ ^%[0-9]+$ &&
       $pid =~ ^[1-9][0-9]*$ && $root == /* && $root =~ ^[[:print:]]+$ &&
       $root != *[#\|]* && -d $root && -x $root ]] &&
    (cd -P -- "$root" && [[ $PWD == "$root" ]]) &&
    row=$("${tm[@]}" -N list-panes -t "$sid:$wid" -F "$fields") &&
    [[ $row == "$sid|$wid|$pane|$pid|0|$root|1|0|0|0" ]] || return 1
  tabs=$("${tm[@]}" -N list-windows -a -F '#{window_id}|#{window-size}') || return 1
  while IFS= read -r tab; do
    [[ $tab =~ ^@[0-9]+\|manual$ ]] || return 1
    if [[ $tab == "$wid|manual" ]]; then found=yes; fi
  done <<< "$tabs"
  [[ $found == yes ]]
}
same_detached_tab
```

Stop on any failure, including empty fields on success. Never retry by title, prefix or index. With the owner's checks still held, revalidate before selection and attachment. `-r` requests read-only and ignore-size together. `-E` preserves the session environment.

```bash
target="$sid:$wid.$pane"
same_detached_tab && "${tm[@]}" -N select-pane -t "$target" &&
  same_detached_tab && "${tm[@]}" -N attach-session -E -r -t "$target"
```

The owner must verify the exact client, target and flags before showing the terminal. From the private control terminal inspect the sole client with the following command. Require the expected client terminal, saved IDs, `client_readonly=1` and `ignore-size`. On mismatch close only the new viewing connection.

```bash
"${tm[@]}" -N list-clients -t "$sid" \
  -F '#{client_tty}|#{session_id}|#{window_id}|#{pane_id}|#{client_readonly}|#{client_flags}'
```

## Detach and check

For `intent=detach`, press Ctrl-b then d in the viewing terminal. Never detach another client or close a tab. After detach or connection loss, return to the same authorized pager. In `less`, press `'` then `a` to return to mark a. Confirm `repo-a/42` still waits for `repo-a/7` in the saved view. Hide the saved view on loss of access. Before reconnecting, start the checks again.

Have the owner reread the original tab and obtain fresh independent Runner status. Report `workerUnchanged=true` only when the same worker remains running. Report a confirmed change as `false` and missing or timed-out evidence as `null` (unknown). A successful detach proves only that the viewer left.

**Disposable check.** Use a dummy worker that records input and `SIGWINCH`, a sibling tab and a marked pager. Try automatic sizing on just one sibling. Expect refusal before selection. With every tab already manual, compare each window's width and height before, during and after a much smaller sole viewer attaches. Expect no resize or signal.

Focus twice and require one viewer on the same pane. Test ordinary text only on the dummy. Expect zero input, one surviving worker, intact siblings and the same marked row after detach. Repeat with a suspended worker, duplicate binding, replaced server and a provider offering writable or waking attachment. Expect zero new connections. Simulate a status timeout after a valid detach and keep the result unknown.
