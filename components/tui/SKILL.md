---
name: aiur-run-tui
description: Use the tui action to inspect a saved build order by keyboard and report a ticket’s recorded blocker offline.
---

# Inspect offline

Use `/aiur-run tui` with `intent=inspect` for a saved, printable view. No tmux, agent or network connection is needed. Confirm the reader may see this revision on this machine. If access is denied, stop before opening the file. Leave workers, dashboards and live sessions alone.

## Try a saved order

Save this simulated Build Order view as `saved order.txt` in a private directory. It shows one ticket per line with the full key first. The waves and holds describe revision `r7` at the time shown.

```text
Build Order r7 saved 2026-12-26 09:00 UTC
repo-a/420  wave 1
repo-b/42  wave 1
repo-a/42  wave 2  waits for repo-a/7
repo-a/7  wave 1
```

For a short result, read the row directly in a local text viewer. To page through a longer view, run this in Bash from the file’s directory. Opening the regular file first catches missing or unreadable input even when the pager would exit successfully.

```bash
(
  file='./saved order.txt'
  if [[ ! -f "$file" ]] || ! exec 3<"$file"; then
    printf '%s\n' missingSource >&2
    exit 1
  fi
  if command -v less >/dev/null; then
    LESS= LESSHISTFILE=- LESSSECURE=1 command less -j1 <&3
  elif command -v more >/dev/null; then
    MORE= MORESECURE=1 command more <&3
  else
    printf '%s\n' 'No viewer available' >&2
    exit 1
  fi
)
```

## Find and mark the ticket

1. In `less`, type `/^repo-a/42([[:space:]]|$)` and press Enter. Check that the top row starts with the full key `repo-a/42`. The pattern skips `repo-a/420` and `repo-b/42`. Stop if the first search fails.
2. Press `n` to check for a second match. If there is one, stop and report the duplicate. Otherwise press Enter to dismiss the message.
3. Press `m` then `a` to mark the top row. Press `g` to jump to the header. Press `'` then `a` to return. Confirm the row still says `waits for repo-a/7`. Press `q` to quit.

Without `less`, use Space to page in `more`, or open the same file in a built-in viewer such as Windows Notepad. Older versions of `more` can ignore `MORESECURE`. Use only paging keys and `q`. Use Find where available and check for one exact match in the first field. Keep the revision and full key so you can return without a pager mark.

Report `repo-a/42` waiting for `repo-a/7` in the saved `r7` view. Live state is unknown. On another machine, recheck access and the saved revision, then search again. On `missingSource`, stop locally.
