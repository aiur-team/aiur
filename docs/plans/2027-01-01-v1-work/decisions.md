# Decisions for the existing V1 order

**January 1, 2027 · v1-delivery-20270101 · planning revision 1**

[Requirements](requirements.md) · [Questions and holds](questions-or-commands.md) · [Current work](../../product-review/queue/README.md)

## The question

How can a worker with no chat history tell what matters next, what has already been checked and what it would take to finish the original outcome? The earlier [investigation](../../product-review/queue/REMAINING.md) found 104 open issues, including the 17 original active checks. It also found no new writable assignment through the public planning page. Adding another source of priority would make that disparity harder to explain.

## Chosen approach

1. Keep the existing GitHub IDs. Use a dated collection inside the existing order. Preserve issue status, the original design, current file holds and claim generations. New evidence updates the same work.
2. Read original component and group metadata from the [V1 graph](https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/docs/research/2026-12-15-aiur-v1-component-review/implementation/graph.json). Trace each follow-up to its assigned brief or the nearest actual consumer. A reference to an original describes ownership. Only a hard edge makes it a prerequisite. Retain distinct website and older CI groupings so they cannot inflate the V1 release.
3. Keep priority, feature, lane, complexity, pickup visibility and the next role independently filterable. Use exactly one role from the [role guide](https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/ROLES.md) per step. The role indicates what kind of help can move the item. It names no assignee. An operator or independent reader may still be required. Size is independent of rank, wait and risk.
4. Compare all authoritative scopes for shared paths. Preserve existing conflict pairs, adding missing pairs without forcing an ordering. Keep an empty public file list empty until a project owner has defined the return. A proposed file, original design path or file in an active PR gives a reader context only.
5. Publish the research with ordinary inputs, an interruption or counterexample, concrete paths, a consumer check and a stopping condition. Return a failed condition to the original writer. Only a distinct outcome with independent acceptance and scope can justify new work.
6. Recompute dependencies with Build Order. Read priority and placement from Build Queue. Compare the two against live issues, open PR files and outstanding Work Claims. The lead still decides readiness under the published constraints. The same eligibility rules apply to every participant.

## Authority and freshness

User decisions define intent. The published issue and follow-up decisions define its approved scope. The current project queue supplies rank, restrictions and recorded paths. Work Claims owns reservations. The responsible host owns evidence about what ran. The reviewed PR head and landed base establish what changed. A dated plan explains those facts. If they disagree, preserve the earlier work and expose the disagreement on the affected action. Refresh only the evidence that changed.

## Discovery policy

A failure of a stated example stays on the existing ticket. A missing consumer observation belongs to its named parent. An optional improvement remains deferred until it affects a required outcome. A new finding gets independent scope only if it changes delivery, is separately verifiable and has a nonoverlapping owner or a recorded serialization rule. Reconcile the old item before minting a successor. [The lost PR links](https://github.com/aiur-team/aiur/issues/10757#issuecomment-8290955498) remain on #10757. [The timing ambiguities](https://github.com/aiur-team/aiur/issues/10735#issuecomment-8290981439) belong to existing guide and command work.

## Evidence boundary

This is a reconciliation of existing tickets and software. No new outside platform or protocol guarantee is needed to identify current owners, queue facts or missing evidence. Provider behavior, real disconnects, delivery to a game and device behavior stay pending until directly observed under the appropriate agreement. The [stage evidence](../../product-review/2027-01-01-factory-evidence.md) distinguishes a fixture from a field result. The January 4 target is a supervised outcome. Broad unattended operation, a new outside trial, paid work, automatic merge and rollout remain separate decisions.

## Follow-up readings on January 1

- [Open PRs](https://github.com/aiur-team/aiur/issues/10488#issuecomment-8291389109) · Reuse one interpretation of ticket links and paths. Loading Donate's planning module also loads contribution policy. Keep that policy out of project scheduling. An ordinary branch with no branch number contributes no ID. An incomplete inventory and a verified empty result must stay distinguishable on every retry. #10757 tests one pass. #10488 tests the consumer.
- [Repair delivery](https://github.com/aiur-team/aiur/issues/10437#issuecomment-8291300584) · Treat manual review text as an observation until an authorized reader confirms the current finding and Tickets supplies its precise destination. A publisher receipt establishes a different fact from a worker receipt.
- [Composer](https://github.com/aiur-team/aiur/issues/10613#issuecomment-8291303007) · Retain both earlier scenarios while correcting what they expect. Assert the identity and persistence of the surviving picture and the exact slot for held text.
- [Inbox](https://github.com/aiur-team/aiur/issues/10800#issuecomment-8291304117) · State what the panel showed at a named revision. A record that remains true in either landing order avoids an unnecessary dependency on a different PR.
