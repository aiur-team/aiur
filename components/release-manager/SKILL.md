---
name: aiur-deploy
description: Verify the running build and actual traffic on each approved deployment target before reporting a release or joint QA result.
---

# Verify one running release

Use `/aiur-deploy` for a read-only `verifyTarget` decision. Separate landing, registry publication, staging and production. Only the deployment controller can change a rollout. Never retry a deployment, promote, revert, publish or expand traffic to answer this question.

1. **Pin the intent.** Record the project, environment, authorized host and instance, operation key, deployment ID, approved routes and audience, expected immutable digest and prior known healthy revision and digest. Bind the intended source revision to the artifact. A later build needs evidence that it includes that revision.
2. **Read the controller.** Use authorized, time-bounded history through the latest revision. Require exactly one record for that target and key across all pages. It must be complete, current and healthy. Recover a lost ID only from that record. A supplied ID must match. On Kubernetes pin context, namespace, workload and revision with an explicit rollout timeout. A successful status command alone proves no serving identity.
3. **Check the route.** Confirm actual traffic matches the approved exposure exactly. In an independent ordinary-user session, make the approved functional read through that route. Check the responding instance, serving digest and expected behavior. A fixture, privileged shortcut or healthy predecessor cannot pass.
4. **Close the receipt.** Recheck identity, grant, health and exposure. Require complete controller and traffic history spanning the read, including a revision that advances on every change. Record the observations, times, evidence references, probe ID, expected and actual result. Return `verified` only for an unchanged match. Otherwise return `held(reason)`. Distinguish a confirmed mismatch from unknown evidence and name the missing check. For a separately authorized restore, return `rollback_verified` only after the prior healthy digest passes the same checks. If recovery fails or cannot be confirmed, return `unresolved(observedDigest, reason)` and stop.

## Two-host example · simulated

For project Orchard in production, both controller records are current and healthy at 10:00–10:01 UTC. Numbers abbreviate immutable digests. The routes below are the complete approved and observed exposure for test accounts. An ordinary session requests level 7 and gets the expected title “Grove” on each route.

| Host | Key / deployment | Prior healthy revision / digest | Expected | Serving | Route | Stable revision | Read | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B | play-2 / D2 | D1 / 1 | 2 | 2 | /play | 42 | P1 passed | verified |
| A | maps-2 / M2 | M1 / 3 | 4 | 3 | /maps | 17 | P2 passed | held |

If `/play` also reaches A, hold B. Verify independent builds separately. A failed sibling does not erase B's receipt. Changed shared inputs require fresh checks for both.

**Joint QA** waits for current overlapping verification of every required target. Confirm all targets before and after the same joint probe and include one receipt per target. When A catches up to 4, probe both together. If B switches 2 → 1 → 2 during P3, its revision changes. Discard P3 even if both endpoints match. Missing history leaves continuity unknown and QA held. Require a fresh authorized probe over a stable pair.
