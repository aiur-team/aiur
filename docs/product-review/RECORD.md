# Recording a component conversation

Use branch `review/v1-product-dialogue`. Only change files under `docs/product-review/`. Keep the [source index](README.md) separate from the [running handoff](HANDOFF.md). Read the latest remote handoff and relevant component record at start, resume and after compaction. Use a dedicated checkout when another agent is working.

Create `components/<group-slug>.md` on the first substantive exchange for that component. Use the filename listed in the index. Keep one file through follow-ups and later revisions. Separate decisions that affect different tools within the group. Cross-link shared effects to the original decision.

## Conversation record

Capture each meaningful turn as a dated question and answer in sequence. Write for someone who missed the whole conversation.

- **Question and context** — the product problem, trigger, expected outcome and a safe concrete example.
- **Answer and evidence** — what the current proposal says, what is verified today, which owner handles the behavior and where the evidence lives. Record relevant versions and links.
- **Follow-up** — the user's correction, constraint, counterexample or preference. Include the practical consequence and why an alternative was accepted or rejected.
- **Result** — agreed direction, an open question, a recommendation awaiting an answer, or a decision replacing an earlier one. Preserve the earlier reasoning. Never fabricate dialogue.

## Takeaways

Keep a concise summary above the chronological record. Name the current intent, scope, non-goals and unresolved disagreement. Include one concrete example of success and one failure or recovery case where relevant. Name affected cards, guides, stable component IDs, issues, other components and proposed changes. Distinguish suggestions from the user's decisions. Record explicit sign-off and its scope only when given.

## Save as you go

1. After every substantive exchange, update the component record and handoff. Keep the most recent answer, next question and any promised follow-up recoverable.
2. Check the staged diff. This repository is public. Paraphrase product reasoning and omit private notes, raw transcripts, private links, account details, credentials and identifying operational data.
3. Commit only that component's conversation and its handoff. Push normally to this branch. Compare local HEAD with the remote branch tip. If they differ, check whether the commit is present and reconcile without overwriting other contributions.
4. Before switching components, verify the completed discussion and takeaways are pushed as their own checkpoint. Share a permalink to that component and its commit. Never mix two component conversations in one commit. If blocked, preserve the exact unsynced notes and report the failure.

This branch records feedback. It does not grant permission to ship, assign tickets, start trials, grant access or edit canonical specifications.
