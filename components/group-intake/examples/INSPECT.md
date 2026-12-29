# Inspect one GitHub issue

An authorized lead can check an issue from a trusted V1 checkout on Node 24. The command never assigns work, approves a change, starts an agent or edits the tracker.

## Try the saved example

```sh
node components/group-intake/examples/inspect.mts --local
```

The editor asks to restore an autosaved draft. Its issue names #9. An export PR touches the same file. The supplied review extends #9 and leaves export separate. Expect one outstanding prerequisite, two hints, two saved replies and no dispatch. This exercises real components with simulated GitHub and caller inputs. It cannot establish live adoption or delivery.

## Read a public issue

Use this mode only with an existing project read permit and allowance for two foreground GETs. Replace the example repository in both arguments. Keep the quotes.

```sh
node components/group-intake/examples/inspect.mts --live 'owner/repo#42' --permit owner/repo --local
```

If your network requires an approved HTTPS proxy, use `node --use-env-proxy` in place of `node` with the existing proxy environment.

The repository must match exactly. `--permit` states the caller's existing scope. It cannot verify organizational policy or grant access. The command never reads a credential, searches other repositories, follows a redirect, or loads files from the target. For a host with a shared budget or changing visibility, use `inspect` with the host's existing authorized `Reader.send` and `permit`. The permit must return a new generation on any change and `null` on loss.

Each invocation captures the ticket, mode, trigger and JSON evidence before the first read. It rechecks the permit before sending and before returning ticket details. A denied send adds no GET to the trace.

[GitHub Access](../../github-access/src/access.ts) admits only the literal issue GET here. The public transport uses `https://api.github.com` and at most two responses of 256 KiB each with a shared 10-second deadline. The [Tracker](../../group-tracker/src/github.ts) reads the first response and its ETag. A second GET uses `If-None-Match`. For a 304 response, the quoted ETag value must match exactly and the optional `W/` prefix may differ. The original ETag remains the revision. For a 200 response, the full ETag and issue data must match. A changed revision or conflicting representation makes the earlier hints stale. A failed recheck, wrong repository, PR, missing ETag or revoked grant gives no ticket detail. No retry, event request, comment read, dependency query or search runs behind the command.

## Use the result

- The default summary and `--json` omit issue text, identities, references, paths and response bodies. `--local` adds the private ticket, exact revision and up to 12 scoped references with reasons. With both flags keep `local` private and pass only `report` onward.
- For an existing dispatcher, use `--agent --json`. Return `kind`, `mode`, `scope`, `evidence`, `next`, `dispatch`, `limits` and `trace` plus `reason` on failure. Exit 0 means a preview was returned. Exit 2 means denied, unavailable or stale. Exit 1 means input or invocation failed. None grants permission.
- `trace` uses the [activity observer](../../group-delivery/examples/ACTIVITY.md). It records actual calls, timing and failures for this invocation. Coverage stays partial. Missing calls remain unobserved. A manual check in `next` is pending. Delivery, speedup and recurrence remain unassessed.

## Reuse authorized local evidence

Supply one trusted JSON object on stdin with `--evidence` (512 KiB maximum). This replaces the saved example's evidence in fixture mode. Each section is optional. A cache alone needs no ticket ETag. The following input works with the fixed example clock.

```sh
node components/group-intake/examples/inspect.mts --evidence --local <<'JSON'
{
  "cache": {
    "observedAtMs": 1800000000000,
    "rows": [
      {"ticket":"example/editor#9","kind":"open","title":"Keep edits safe"},
      {"ticket":"example/editor#11","kind":"closed","title":"Restore a draft","closedAtMs":1799999999000},
      {"ticket":"example/editor#12","kind":"pr","title":"Portable export","paths":["src/draft.ts"]}
    ]
  }
}
JSON
```

For a live issue use the original observation times in Unix milliseconds and the same permitted visibility. Never refresh a timestamp simply to reuse old data.

The path limit applies to the inspected issue and each cached row. Only the first 100 paths in each list are considered. A truncated or malformed list increments `evidence.related.partialPaths` and keeps a supplied comparison incomplete.

- `cache.rows` takes up to 200 cached open issues, closed issues from the last 30 days and open PRs with up to 100 paths each. Hints rank same-repository references first, then specific identifiers, exact paths, two or more uncommon title words (`rare`), then one (`weak`). Up to four uncommon words are selected by frequency within the scoped rows. `evidence.related` lists the window, counts, skipped rows, missing paths, unresolved links and omitted hits. A row can match several signals. No match describes only the selected evidence. A shared file cannot decide whether outcomes are identical.
- `snapshot` binds `ticket`, `revision` (the exact ETag) and `observedAtMs` to optional `paths`, `ownerHints` (strings), `claim` (`holder` and `generation` strings), `history` and `prerequisites`. A hint, label or assignee supplies no claim. Missing claims remain unknown. After five minutes a snapshot is ignored and a stale cache yields hints only.
- `history` holds `items` (one saved GitHub event page) and `complete`. A full page of 100 events needs another page, so its coverage stays unknown. `prerequisites` needs the matching `generation` (`created` or the last reopen event ID), `items` (same-repository references) and `coverage` (`complete`, `partial` or `unknown`). [Build Order](../../group-build-order/planner/analyzeOrder.ts) treats supplied edges as outstanding. An ordering phrase with a reference and no observed edges prompts a manual check. It creates no dependency.
- `skill` takes trusted UTF-8 `text` for the Intake guide and a separately approved `sha256` pin. [Skills](../../group-skills/manifest.ts) checks these bytes up to 64 KiB in memory. A match says nothing about who approved the pin.
- `comparison` takes the current `actor`, `proposal` and earlier `review` from [Intake](../src/intake-policy.ts). Use `owner/repo#number` for each reference, including the inspected ticket. Include `revision` and `claim` on each issue row. Keep the original proposal digest, actor, revisions, claims and human overlap decisions. See `example()` in [the command](inspect.mts) for a complete record. A caller's `complete: true` and a current Intake verdict apply only to that supplied comparison. Independent search coverage remains partial or unknown. Changing a claim generation invalidates the reviewed comparison.

## Compare with a direct read

| Question | One GitHub GET | This preview |
| --- | --- | --- |
| What changed while I read it? | One representation | A second conditional GET checks the first ETag |
| What might overlap? | Read prose and find related work manually | Compare scoped references, titles and paths from the supplied window |
| Can the agent proceed? | Check ownership, dependencies and policy separately | Distinguish caller evidence, missing checks and stale reviews. Keep assignment with its owner |

The additional read costs one request. Both paths need a person to compare outcomes. A closed issue alone cannot verify delivery.

```sh
node --test components/group-intake/examples/inspect.test.mts components/group-intake/examples/candidates.test.mts
```
