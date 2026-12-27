# Create detached and inspect

Use this on the owning machine after [matching the workspace and profile](../SKILL.md). The example uses Bash and tmux 3.5a. The owner supplies a trusted binary, a sanitized environment and a user-local socket in a private directory (mode 0700). Give each server start a fresh socket path and `serverInstance`. Never reuse a path for a replacement server. A PID alone cannot identify it. Keep other trust boundaries off this server.

## Open one project shell

Use a stable, unique `name` for the approved tuple. Check the host boot, user, project, account, profile revision and canonical launch root on every open. The example profile runs Bash without startup files. Use it only when that is the approved profile. Never paste an instruction into a shell command or tmux format.

Run the following fragments separately on the owner. Require the checks to pass **before any creation**. Reject control characters in every requested label and path before normalization. Use the same locale for creation and lookup. On a host without a verified UTF-8 locale, accept only printable ASCII. Refuse any other path before opening a shell. This profile also excludes the format marker and field delimiter.

```bash
export LC_ALL=C
if [[ $(LC_ALL=C.UTF-8 locale charmap 2>/dev/null) == UTF-8 ]]; then
  export LC_ALL=C.UTF-8
fi
tm=( "$tmux_bin" -S "$socket" -f /dev/null )
fields='#{session_id}|#{window_id}|#{pane_id}|#{pane_dead}|#{session_path}'
valid_target() {
  [[ $name =~ ^[A-Za-z0-9][A-Za-z0-9-]{0,47}$ ]] &&
    [[ $root == /* && $root =~ ^[[:print:]]+$ && $root != *[#\|]* && -d $root && -x $root ]] &&
    (cd -P -- "$root" && [[ $PWD == "$root" ]])
}
valid_target
```

A missing directory or different physical root means `wrong_workspace`. Refuse unsafe input. For an authorized **new** open with confirmed absence, capture stdout, stderr and exit status separately. Never run this step on reconnect.

```bash
"${tm[@]}" new-session -d -s "$name" -c "$root" -P -F "$fields" /bin/bash --noprofile --norc -i
```

- On success keep the creation row privately. Only a verified new session sets `created=true`.
- On this version, exit 1 with exactly `duplicate session: app` for `name=app` means another session holds the name. Inspect the winner and require the owner's binding before reuse. Set `created=false`.
- An unrelated confirmed failure means `create_failed`. Never infer a duplicate from a prefix match. After a lost reply reconcile the original open with the owner. Wait if its identity is uncertain. Never create a second shell to find out.

## Inspect before attaching

On this private server, inspect **all** panes of the exact session. The leading equals sign and trailing colon both matter. A bare `app:` can find `app-test`.

```bash
"${tm[@]}" -N list-panes -s -t "=${name}:" -F "$fields"
```

Require success and one complete row such as `$4|@8|%11|0|/work/team one/app`. Parse as data. Require native IDs with their literal prefixes and decimal digits. An empty field even on exit zero, several rows or an unsupported format means `unsupported`. A vanished return target, changed server or changed IDs mean `stale`. Compare `session_path` with the verified launch root, even after the shell changes directory. A different root means `wrong_workspace`. Require `pane_dead=0`. A dead pane is stale.

Compare with the creation row or original binding. Record server, session, window and pane together with the verified tuple. In the background return the binding and a display hint only. To join, recheck authority and the entire binding immediately before use. Pass only the **saved** native IDs. Keep replacement and focus serialized on the owner. If that cannot be guaranteed, stop.

```bash
"${tm[@]}" -N attach-session -E -t "${session_id}:${window_id}.${pane_id}"
```

On disappearance report `stale`. Never retry by name, kill a conflicting session or detach another client. Detach only this client with the configured detach key. In a disposable test, race two opens, then replace the winner under the same name and root. Expect one original shell and no attachment to its replacement.

## Reconcile a managed agent tab

Runner owns the worker. Keep one managed group per authorized project and trust boundary, separate from project shells. Require equal authority over all reachable panes. Only `prepare` can allocate a named window for an admitted attempt. Under the owner's reservation lock recheck grant, generation and capacity. Reuse an existing reservation before counting new work. Capture the primary pane and window IDs at creation. Repeating a window title is legal in tmux.

Exercise this with simulated Runner records at `max_tabs=2` (default 8).

1. Race two opens for X. Reserve once, save its native binding and drop the first reply. Recover the same tab by attempt reference. A missing binding leaves the attempt uncertain.
2. Give Y the same safe title. Keep two distinct bindings. A third attempt gets `full` without eviction. Reopening X still works.
3. Before focus require the stored group, root, profile, server and native IDs, run, attempt, child, generation and original live worker. Reject a control character in the label or a replacement worker, even if the title and pane still match. Leave other clients alone and refer recovery to Runner.
