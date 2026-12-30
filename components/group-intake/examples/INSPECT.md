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

- The default summary and `--json` omit issue text, identities, references, paths and response bodies. `--local` adds private ticket and revision details, observed links, ordering questions and a shortlist with reasons. One shared path per hit shows where each side came from. Keep `local` private and pass only `report` onward.
- A single uncommon title word on its own contributes to `evidence.related.weakOnly`. Use `--local --json` for these references in `local.weak`. The 12 places go first to stronger hits in `local.hits`. Weak detail uses only the remaining places. Counts cover all matching rows in the selected window.
- For an existing dispatcher, use `--agent --json`. Return `kind`, `mode`, `scope`, `evidence`, `next`, `dispatch`, `limits` and `trace` plus `reason` on failure. Exit 0 means a preview was returned. Exit 2 means denied, unavailable or stale. Exit 1 means input or invocation failed. None grants permission.
- `trace` uses the [activity observer](../../group-delivery/examples/ACTIVITY.md). It records actual calls, timing and failures for this invocation. Coverage stays partial. Missing calls remain unobserved. A manual check in `next` is pending. Delivery, speedup and recurrence remain unassessed.

## Reuse authorized local evidence

Supply one trusted JSON object on stdin with `--evidence` (512 KiB maximum). This replaces the saved example's evidence in fixture mode. Each section is optional. A cache alone needs no ticket ETag.

Use your existing tracker's authorized issue and PR cache. Copy each ticket reference, title and status into a row, and include the exact changed files from the corresponding PR observation when available. Keep the original observation time. An authorized lead can add likely files and native links for the inspected issue in a separate `snapshot`. The command does no extra lookup.

```sh
node components/group-intake/examples/inspect.mts --evidence --local <<'JSON'
{
  "snapshot": {
    "ticket": "example/editor#7",
    "revision": "W/\"r7\"",
    "observedAtMs": 1800000000000,
    "paths": ["src/selection.ts"],
    "parent": "example/editor#2",
    "blockers": ["example/editor#14"]
  },
  "cache": {
    "observedAtMs": 1800000000000,
    "rows": [
      {"ticket":"example/editor#9","kind":"open","title":"Keep edits safe"},
      {"ticket":"example/editor#11","kind":"closed","title":"Restore a draft","closedAtMs":1799999999000},
      {"ticket":"example/editor#12","kind":"pr","title":"Portable export","paths":["src/selection.ts"]},
      {"ticket":"example/editor#13","kind":"pr","title":"Keyboard navigation","paths":["src/draft.ts"]},
      {"ticket":"example/editor#15","kind":"pr","title":"Import settings","paths":["src/routes.ts"]}
    ],
    "merged": [
      {"ticket":"example/editor#4","parent":"example/editor#2","mergedAtMs":1799999998000,"paths":["src/routes.ts"]},
      {"ticket":"example/editor#5","parent":"example/editor#2","mergedAtMs":1799999999000,"paths":["src/routes.ts"]}
    ]
  }
}
JSON
```

Here #12 shares the supplied file and #13 shares a path named in the ticket. #15 is a question. Two merged PRs under parent #2 touched its route table. Check with the author before changing plans. The parent and blocker supply no scheduler prerequisites.

### Find possible files without typing paths

Use a fresh cache of open PR paths. The preview can flag `src/AudioMixer.tsx` for “Reorder the audio mixer” or a mention of `AudioMixer`. A name needs two distinct, specific words and a single matching file in this window. A filename alone, an ambiguous name or a name seen only in a cached title is insufficient.

If your tracker already records merged PR paths, include up to 60 recent changes in `cache.merged`. Use the observed parent of the work each PR closed. Omit unknown links. Two distinct merges in the 30 days before preview under the ticket’s observed `snapshot.parent` put a shared open path first. A PR also listed as merged cannot be suggested as open. No additional query runs.

Check `local.suggestions` privately for up to three files and the first three open PRs per file. Only the count (`evidence.suggestedFiles`) is shared. These leads never count toward matches, coverage, routing or approvals. Stale evidence, a rejected snapshot or truncated inputs can suppress them. An empty list cannot rule out conflict.

### If a shared file disappears

Look for `Snapshot skipped` or `evidence.snapshotReason`. Skipping a snapshot removes its paths and native links. Cached rows and references in the issue can still match. An empty result cannot rule out a collision.

- **Revision differs** · Bind the evidence to the first issue GET from the same reader. The public CLI reads anonymously. A signed-in request can return a different ETag for the same issue. Keep the complete value including quotes and any `W/` prefix. Only the HTTP 304 recheck can vary that prefix.
- **Ticket differs** · Check the full repository and issue number. Use a fresh observation of that ticket.
- **Time invalid or expired** · Record the original observation time in Unix milliseconds. Refresh evidence older than five minutes. Never change a timestamp or paste a new ETag onto old evidence.
- **Issue changed during recheck** · Review the new issue and compare again.

Reuse a recent authorized observation to avoid another lookup. A successful `--local --json` preview includes the original ETag in `local.revision`. Keep it private. For a signed-in tracker, supply its own authorized `Reader` to [`inspect`](inspect.mts) for both calls.

### What counts as evidence

- `cache.rows` takes up to 200 open issues, closed issues from the last 30 days and open PRs. The command ranks same-repository references first, then exact paths, specific identifiers, two or more uncommon title words (`rare`), then one (`weak`). An identifier can occur in at most one fifth of the eligible titles, with a minimum threshold of two and a maximum of four. The comparison uses up to four uncommon title words. A row can match several signals. `evidence.related` lists the window, counts, skipped rows, missing paths, unresolved links and omitted hits. No match describes only this window.
- `paths` takes up to 100 repository-relative files per snapshot or row, each at most 256 characters. A malformed or truncated list increments `evidence.related.partialPaths` and keeps a supplied comparison incomplete. Use forward slashes. Absolute paths, traversal and globs are ignored. A leading `./` is optional in these lists. The command compares exact case and the entire path. `grid.ts` never expands to `src/grid.ts`.
- In the inspected title or body and cached titles, a dotted name needs a directory, a leading `./` or a line location to count as a file. Examples include `src/grid.ts`, `./package.json` and `package.json:27`. This keeps mentions of products like Node.js or domains like github.com from filling the shortlist. A root file can always be supplied directly in `paths`.
- `snapshot` binds `ticket`, `revision` (the exact ETag) and `observedAtMs` to its evidence. A changed revision withdraws the snapshot. After five minutes a snapshot is ignored and a stale cache yields hints only. Optional `ownerHints` are strings. Only `claim` supplies a `holder` and `generation`. Missing claims remain unknown.
- Supply a native `parent` as one same-repository ticket reference and `blockers` as a list of up to 100 such references. Omit unknown fields. A self-reference, foreign or malformed blocker invalidates the list. `tracker.native` reports the source of the parent and number of distinct blockers, or unknown. These observations supply no scheduler gates.
- `history` holds `items` (one saved GitHub event page) and `complete`. A full page of 100 events needs another page, so its coverage stays unknown. `prerequisites` needs the matching `generation` (`created` or the last reopen event ID), `items` (same-repository references) and `coverage` (`complete`, `partial` or `unknown`). [Build Order](../../group-build-order/planner/analyzeOrder.ts) treats only these supplied edges as outstanding.
- For “after #12”, check for #12 among the observed blockers or validated prerequisites. A parent or a different blocker leaves the question open. `tracker.orderingHint` prompts manual review and `local.ordering` names up to 12 unresolved same-repository references. Ambiguous or foreign references can prompt review without exposing their names. Prose never creates a dependency.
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
