# Return to the same shell

Two local terminals, A and B, share one disposable project shell. Use Bash and GNU coreutils. In both terminals set `tmux_bin` to the absolute path of a verified tmux 3.5a binary. Start outside tmux in two clean environments under the same authorized user on one host and boot. Use a private test account with no untrusted processes. Run the fragments in order and stop on an unexpected result. This exercise never probes an Aiur daemon or starts an agent.

## Race two background opens

In A make a private directory. Give B the exact value of `lab` privately. Assign the fresh socket to this one server incarnation. Never start a replacement on it.

```bash
umask 077
lab=$(mktemp -d /tmp/aiur-rejoin.XXXXXXXX) &&
  mkdir -p -- "$lab/team one/notes" &&
  mkfifo -- "$lab/team one/move" "$lab/team one/finish" &&
  printf 'draft ready\n' > "$lab/team one/saved" &&
  printf '%s\n' "$lab"
```

In both terminals set `client=A` or `client=B` respectively. Approve only this project, physical root, account and clean Bash profile. Prepare both terminals before the race. Run the [native check](../references/tmux.md#open-one-project-shell) in each with `name=app`, `socket="$lab/owner"` and `root="$lab/team one"`. Stop on refusal. Keep its `LC_ALL` for every call.

```bash
root="$lab/team one"
socket="$lab/owner"
tm=(env -i HOME="$lab" PATH=/usr/bin:/bin SHELL=/bin/bash HISTFILE=/dev/null
    TERM=xterm-256color LC_ALL="$LC_ALL" "$tmux_bin" -S "$socket" -f /dev/null)
fields='#{session_id}|#{window_id}|#{pane_id}|#{pane_dead}|#{session_path}|#{pane_pid}'
cd -P -- "$root" && [[ $PWD == "$root" ]]
```

Run this **once in each** as close together as possible. This is the only creation step.

```bash
"${tm[@]}" new-session -d -s app -c "$root" -P -F "$fields" \
  /bin/bash --noprofile --norc -i > "$lab/$client.row"
printf 'status=%d\n' "$?"
```

Require one success and one exit 1 with exactly `duplicate session: app`. Both callers inspect the winner. In both terminals set `winner` to the successful letter. Record the original server, tuple and creation row privately. Require one complete row with IDs like `$0`, `@0`, `%0`, dead flag 0, launch root and positive shell PID. Only the winner reports `created=true`.

```bash
saved=$(cat -- "$lab/$winner.row")
IFS='|' read -r sid wid pane dead launched pid < "$lab/$winner.row"
inspect_rejoin() {
  "${tm[@]}" -N list-panes -s -t '=app:' -F "$fields"
}
same_shell() {
  local row
  [[ $sid =~ ^\$[0-9]+$ && $wid =~ ^@[0-9]+$ && $pane =~ ^%[0-9]+$ &&
     $dead == 0 && $launched == "$root" && $pid =~ ^[1-9][0-9]*$ ]] &&
    row=$(inspect_rejoin) && [[ $row == "$saved" ]]
}
inspect_rejoin
same_shell
```

## Leave both clients

In A enable exit evidence on this pane only. Then run the attach line in A and B. Before **each** action recheck the current grant, host, tuple and server with the owner. Keep replacement serialized with the check and action. Never attach by name or use a command that detaches other clients.

```bash
same_shell && "${tm[@]}" -N set-option -p -t "$pane" remain-on-exit on
```

```bash
same_shell && "${tm[@]}" -N attach-session -E -t "$sid:$wid.$pane"
```

Both clients see one pane. In **that pane**, type these lines once. Check that `$$` equals the recorded PID, the path is the launch root and one local read prints `draft ready`. The shell waits on the private pipe.

```bash
printf '%s %s\n' "$$" "$PWD"
cat -- saved
IFS= read -r mark < move && [[ $mark == move ]] && cd -- notes
```

Press Ctrl-b then d in A. B must stay attached. In A define these checks and run `observe_rejoin` once. Expect one client. Detach B the same way. Run `observe_rejoin` again and require zero.

```bash
observe_rejoin() {
  same_shell && "${tm[@]}" -N display-message -p -t "$pane" '#{session_attached}|#{pane_current_path}'
}
release_marker() {
  [[ $1 == move || $1 == finish ]] && [[ -p $root/$1 ]] &&
    timeout 5 /bin/bash --noprofile --norc -c 'printf "%s\n" "$1" > "$2"' marker "$1" "$root/$1"
}
```

In A run `release_marker move`. Check `observe_rejoin` for zero clients and `$root/notes`. From the original project in B repeat **only the attach line**. Type `printf '%s %s\n' "$$" "$PWD"`. Expect the same PID in `notes`. A changed current directory never replaces the launch root.

## Stop at a stale target

In that test pane type `IFS= read -r mark < ../finish && [[ $mark == finish ]] && exit`. Detach B. In A require zero clients, run `release_marker finish` and inspect with `inspect_rejoin`. Wait for the same row with dead flag 1. Rejoin is now `stale`. Do not respawn anything.

For cleanup require the original owner and grant, unchanged server and tuple, one matching dead pane, zero clients and no other work. Only A may remove this exact test session.

```bash
row=$(inspect_rejoin) && [[ $row == "$sid|$wid|$pane|1|$root|$pid" ]] &&
  count=$("${tm[@]}" -N display-message -p -t "$pane" '#{session_attached}') &&
  [[ $count == 0 ]] && "${tm[@]}" -N kill-session -t "$sid"
```

Leave the test directory with `cd -- /tmp` in A and B. After confirmed server exit remove only the test files, pipes, receipts, private socket remnants and empty directories this exercise created. Never clean up a lookalike.

## Change one observation offline

- Repeat in a fresh lab with `Zoë one` in place of `team one` and a separate `Zo_ one` directory. In UTF-8 both rows must name `Zoë one` exactly. A lookup as `Zo_ one` must fail. With only the C locale, reject the accented root before creation and leave no shell. A control character always fails.
- Replace the detached shell with another `app` at a different root, or repeat its numbers on a fresh server. The old binding is stale. Make zero attachments and leave the replacement untouched. Check the unsafe shortcut too. A bare `app:` can find `app-test`. Require `=app:`. Report `unsupported` on incomplete identity even at exit zero.
- Lose host A and try the same path on host B. Remote return is `unsupported`. Keep the saved result and refer recovery to Runner. For a simulated intake refusal `missing write grant`, return that reason with zero edits and no alternate route.
- In a separate [managed tab simulation](../SKILL.md#keep-managed-agents-separate), detach both clients from X (`@30`, `%40`, worker `w7`). Recheck authority for every reachable pane, the stored group, root, profile, run, attempt, child, generation, server and native IDs. Focus X by its tab reference only while Runner verifies the original live worker. Replace worker `w7` or the server with the same native numbers. Refuse focus as `stale`. Leave the new pane untouched. Never prepare on return.
- In the original managed group, mark X finished. Refuse retirement until Runner saves the final result outside tmux. Recheck ownership, retirement permission, the exact binding, zero occupants and no surviving processes or user panes in X. Retire only X by reference. Preserve sibling Y and all user panes. A pane exit alone cannot authorize retirement.
