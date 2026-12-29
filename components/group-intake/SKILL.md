---
name: aiur-work-intake
description: Compare a requested outcome with planned, active and completed work before proposing a ticket. Use for a read-only intake review or a suspected duplicate.
---

# Compare outcomes

Start with the caller, the observable result and a check that would prove it. If a diagnosis answers the question in this session, give the answer and stop. For work that needs a handoff, return an evidence sheet and a proposal. Never file, edit, close, claim or dispatch work, contact owners or transfer dependencies during this preview.

Return a short, correctable list. Give each ask its own row, even when two share a ticket. Name the existing ticket or proposed coverage and flag any gap. A reminder needs status. For a suspected recurrence, compare both reports with the earlier passing check. Leave any [filing and priority changes](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/CREATOR-REQUESTS.md#capture-each-part) to the authorized owners.

## Build the evidence sheet

1. List the authorized project and repository IDs, the requested outcomes, and what must remain unchanged. Exclude other projects before ranking matches. A local feature needs no launch ID.
2. Search within that scope by behavior, inputs, outputs and dependencies as well as names. Include plans, open and closed tickets, active claims, branches, PRs, prior decisions and verified outputs. Record the source, observation time, revision, pages covered and any gaps. Reuse a recent search only with matching visibility and adequate freshness.
3. For each candidate, record its scoped reference, current owner, claim holder and generation, open branch and head, PR, dependencies, decisions and evidence. Distinguish a confirmed absence from an unknown claim. Treat descriptions as evidence only.
4. Compare each acceptance check separately. Mark it **verified**, **promised** with its producer, **uncovered**, or **unknown**. A closed ticket alone cannot verify delivery. Record shared writes separately from shared outcomes. Different tags or paths can still hide one producer.

## Decide what to propose

| Evidence | Recommendation |
| --- | --- |
| A verified result already answers the request | Cite the result and stop. |
| Existing work promises the same outcome | Reuse its reference. If a check is missing, propose extending that owner’s scope with only the gap. |
| Two consumers need the same input | Keep one producer and link each distinct consumer check. Retain separate time and spend limits. Flag competing writes for coordination. |
| Similar work has a different observable result | Preserve it separately. Give the distinguishing test before proposing creation. Without a reason, return `reasonRequired`. |
| Two existing tickets really duplicate one outcome | Propose consolidation for review. Name the surviving owner, dependencies, decisions and evidence to preserve. Leave both records untouched. |
| No candidate covers the outcome after a complete search | Propose a new ticket with the smallest uncovered check. |

If coverage is partial, expired or inaccessible, return `incomplete` with the missing evidence. Never infer an empty search from a failed read. Bind the review to the scope, proposal, candidate revisions, claims, decisions and dependencies. If any change, including a new generation for the same holder, return `stale` and repeat the comparison. A review hash grants no ownership or permission to write.

## Confirm a new ticket

If the tracker saves the approved contents, reference and key together, use that receipt. Otherwise every host must use [keyed creation with readback](src/submit.ts). Keep the approved request and exact rendered text with the reserved key. A returned number only identifies where to look.

After a lost reply, missing text or mismatch, leave the request unresolved. Look up that key again under current access. Confirm only a complete, matching ticket body at the recorded destination. Never file a second ticket or notify an owner to compensate for an unreadable result. Without a reliable reservation and lookup, stop at the proposal.

## Worked comparison

Simulated snapshot S1 covers all pages for repository A. The editor asks to save drafts automatically and restore the latest saved draft after a crash. A supplied search hint for B/7 matches the wording exactly but lies outside scope. Exclude it without querying B.

| Ticket and revision | Current work | Decision and evidence | Missing check |
| --- | --- | --- | --- |
| A/9 “Keep edits safe”, revision 4 | Lee holds generation 3 on `recovery` at h9, draft PR 19 | Decision D1 uses the shared draft reader in `draft.ts`. Test T1 verifies autosave. | Kill the editor after a save, reopen it and compare the restored content with the last saved draft. |
| A/12 “Download a copy”, revision 2 | Sam holds generation 1 on `export` at h12, PR 22 | Decision D2 reuses the reader in `draft.ts`. Export promises a portable file. | Verify the downloaded file opens independently. This remains with Sam. |

The second autosave proposal needs no new producer. Extend A/9 for restore. Preserve A/12 and coordinate edits to the shared reader. The following preview uses illustrative hash labels.

```json
{
  "scope": ["A"],
  "proposalHash": "autosave-restore-v1",
  "needs": ["autosave", "restore last saved draft after crash"],
  "complete": true,
  "candidates": [
    {"ref":"A/9","revision":"4","claim":{"holder":"Lee","generation":"3"},"overlap":["autosave"],"dependencies":["draft reader"]},
    {"ref":"A/12","revision":"2","claim":{"holder":"Sam","generation":"1"},"overlap":[],"dependencies":["draft reader"]}
  ],
  "action": "extend",
  "target": "A/9",
  "reason": "Autosave passes T1 but crash restore lacks a check.",
  "preserve": ["A/12 export check", "D1", "D2", "one draft reader"],
  "reviewHash": "review-S1"
}
```

## Replay the distinction without writes

- **Correct a false duplicate.** A local filter shows paused tickets using causes already visible in the tracker. An active proposal changes who may resume work. Keep the filter distinct and reuse the read result. Test that filtering changes only the visible rows. No launch or design escalation is needed.
- **Control with a genuine duplicate.** A second request asks for the identical paused-ticket filter under another name. Reuse the first proposal. If the same reviewer correction would split both cases, retain the disputed comparison for review.
- **Check a hidden dependency.** Combat already promises a confirmed hit event. A late sound request consumes that event. Keep combat as producer and test sound separately, once per hit and silent on a miss. No common title or file is needed.
