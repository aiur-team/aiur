# Combine two tickets without losing context

Use this after the [outcome comparison](../SKILL.md#decide-what-to-propose) finds that two tickets really promise the same result. If only part of one overlaps, extend the owner's scope instead. This checklist prepares a transfer record for review. It grants no permission to edit, notify or close anything.

## Transfer checklist

Call the ticket that will close the **source** and the one that stays the **survivor**. "A requires C" means C must finish before A.

1. **Read both tickets again.** Record each scoped reference, revision, owner, and claim holder and generation. If either ticket changed since the review, return `stale`. If any page, link direction or owner cannot be read, return `incomplete`.
2. **List everything the source holds.** Give each item its own row: requirements with their checks, decisions, open branches and PRs, everything the source requires, and everything that requires the source. Include links to other repositories. An empty list needs a completed read.
3. **Choose where each item goes.** Copy it to the survivor, or name the survivor's item that already covers it. If two decisions conflict, or a decision has no clear answer, the row stays open for a person.
4. **Test the combined links before any edit.** Replace the source with the survivor in every link, then:
   - A direct link between the two becomes a self-link. List it as dropped, with the reason. Never write it.
   - Follow the requirements onward from the survivor. If any path returns to it, stop and show the whole path. Look through every ticket on the way, because each direct link can look fine alone.
5. **Get the record approved.** Approval covers these exact revisions, claims and rows. The tracker owner guards each edit.
6. **Copy, then check, then remove.** Write each new item on the survivor and read it back before removing the old link. A dependent should never be left waiting on nothing.
7. **Close the source last.** Every row must be `verified` against the survivor, and both tickets must still match the record apart from the edits listed in it. Tell both owners through the tracker owner's approved route. Otherwise leave the source open and list the unfinished rows.

| Row status | Meaning | Can the source close? |
| --- | --- | --- |
| `planned` | Not copied yet | No |
| `written` | Sent, but not read back, or its old link is still there. This includes a lost reply. | No |
| `verified` | Read back from the survivor, or from the dependent for an incoming link, with any old link gone | Yes, once every row is |
| `dropped` | A self-link, with its reason approved | Yes, once every row is |
| `blocked` | A cycle, conflict or missing decision | No |

## Worked transfer

A/1 and A/2 both ask for crash recovery. A/2 stays because its owner has an open PR. C is A/3 and D is A/4. All values are simulated.

```json
{
  "example": "transfer",
  "source": {"ref":"A/1","revision":"5","owner":"Ann","claim":null},
  "survivor": {"ref":"A/2","revision":"8","owner":"Ben","claim":{"holder":"Ben","generation":"3"}},
  "links": [["A/1","A/3"], ["A/4","A/1"]],
  "rows": [
    {"item":"requirement","value":"Restore the last saved draft after a crash","to":"A/2 acceptance","status":"planned"},
    {"item":"decision","value":"D1 keeps one draft reader","to":"A/2 decisions","status":"planned"},
    {"item":"requires","value":["A/1","A/3"],"to":["A/2","A/3"],"status":"planned"},
    {"item":"requiredBy","value":["A/4","A/1"],"to":["A/4","A/2"],"status":"planned"}
  ],
  "close": false
}
```

A/2 now also waits for A/3, and A/4 waits for A/2. No path returns to A/2, so the record can go to review. A/1 closes only after all four rows are verified.

## Resume after an interruption

The run stops after copying C. The reply for the decision was lost.

```json
{
  "example": "interrupted",
  "statuses": {"requirement":"verified","decision":"written","requires":"verified","requiredBy":"planned"},
  "unfinished": ["decision","requiredBy"],
  "close": false
}
```

A/1 stays open and A/4 still waits for it. To resume, read the survivor before writing anything:

- If D1 is there, mark it `verified`. Do not post it again.
- If a complete read shows it is missing, write it once. If the read is partial, leave the row `written`.
- Add A/4 requires A/2 and read it back. Only then remove A/4 requires A/1.
- If a revision or claim changed for any reason other than a listed edit, stop and review the record again.

Running the same record twice must leave the same links and no duplicate comments.

## Stop on a hidden cycle

A/1 is to move into A/2. A/1 requires A/3, A/3 requires A/4, and A/4 already requires A/2. No two of these tickets require each other.

```json
{
  "example": "cycle",
  "source": "A/1",
  "survivor": "A/2",
  "links": [["A/1","A/3"], ["A/3","A/4"], ["A/4","A/2"]],
  "cycle": ["A/2","A/3","A/4","A/2"],
  "blocked": ["A/1","A/3"],
  "close": false
}
```

Leave A/1 open and write none of these links. Show the path to the owners. They can narrow the A/3 requirement, split the shared part or keep both tickets. Never remove a link just to make the check pass.

A missing decision stops the transfer in the same way. If A/1 says "keep drafts for 30 days or forever, to be decided", carry the question over as a `blocked` row with the person who can answer it. Do not pick an answer.

## When a smaller step is enough

If the source has no decisions, open work or links in either direction, a comment on each ticket and a guarded close are enough. Confirm those empty lists with complete reads first. If the tickets only share a file or similar wording, keep both.
