---
name: aiur-tools-route
description: Preview whether a native provider or authorized bridge can perform a specific operation for a known target. Use before messaging a session or delegating work.
---

# Choose a route

Use `/aiur-tools route` to answer “Can this account do this work for this recipient and get the required result back?” Return a decision only. Never send a probe message, upload content, wake a session, launch a worker or change permissions to test a route.

## State the request

Record the account, sender, target (including channel and recipient), binding, required major version, operation ID and prior outcome. For a send, use the original `messageId` as `operationId`. Distinguish a launch option from an existing session. A launch option can be checked before a session exists. A message needs a verified existing endpoint.

List required operations, input kinds and features separately from preferences. For unattended work, include every control and return path the caller will need while absent. Check each direction independently.

| Need | Evidence required on this binding |
| --- | --- |
| `send` | The sender can address this endpoint and the recipient can receive the required input. Check text, image and audio separately. |
| `wake` | The target can start an idle turn under the current listener policy. A queue alone is insufficient. |
| `launch` | The account may start the selected worker on this host with the requested settings. Inspect the listing and grant only. |
| `cancel` | The controller can stop the specific attempt and obtain confirmation. |
| `result` | The caller can retrieve the outcome for that attempt. Check a worker reply separately when required. |
| `read` or `conditionalUpdate` | The account can read the named resource or perform the specified guarded change, respectively. |

For delegation, check each required feature (`ticketHistory`, `workerInput`, `workerReply`, `eventReplay`, `reviewRequest`) against the same worker binding. Include host contributions only when they apply to that worker. Reading history proves neither input nor reply.

## Apply chooseRoute

Use the first matching row. Keep the original target fixed. A bridge requires its own authorization for both the destination and the content it would carry.

| Condition | Decision |
| --- | --- |
| A prior operation was refused or the authority explicitly refuses the request | `refused`. Stop. Never forward around a refusal. |
| The original operation was accepted or its outcome is unknown, including a timeout | `checkReceipt`. Reconcile the original ID on its original route. Do not resend or switch routes. |
| Prior state is `none` or confirmed `unsupported` before any effect, and a native offer meets every requirement | `native`. Identify the matching binding. |
| No qualifying native offer, no prior effect or refusal, and an independently authorized bridge meets every requirement | `authorizedBridge`. Identify that bridge and its destination. |
| Otherwise | `unavailable`. List every missing or unverified requirement per candidate, including scope or membership gaps. |

An offer qualifies only when its account, target, binding and major match, the grants cover the operation, and all required capabilities are verified together. Compare observation time with current time under the authority’s freshness policy. Refresh stale or uncertain evidence through authorized read-only discovery. If freshness cannot be established, report it missing. Never combine partial offers across sessions.

For a native child, verify the parent’s control of the current attempt. For an independent peer, verify its inbox and the reverse route. For an owned cross-provider thread, verify controller access and result visibility. For a group, check current membership, audience and each intended recipient’s wake policy. Group acceptance cannot prove individual consumption.

Return the decision, target, evidence used and missing requirements. The caller must recheck grants before acting and verify the resulting worker after launch. A preview grants no authority.

## Worked examples with simulated evidence

- **Same session.** Account P has a current v1 text send grant and offer for active session S in channel A. A foreground message M1 needs only text and `send`. With no prior attempt, choose `native`. If M1 times out, return `checkReceipt` for M1 even if a bridge is available.
- **Unattended work.** The same send-only listing cannot support a Claude Code launch that needs cancellation and result lookup. Return `unavailable` with missing `launch`, `cancel` and `result`. Inspecting the launch option starts zero workers.
- **Alternate channel.** P can send and wake in A. The request needs an image read and a wake in B. Check B’s membership afresh. P is absent and no B offer proves those capabilities. Return `unavailable` with missing membership, `read`, image support and `wake`. Leave the image in place. Do not substitute A or wake B.
- **Lost update.** A live worker confirmed revision 7. Its route lacks mid-turn input for revision 8. Return `unavailable` for that requirement. If an earlier notice was queued, check its receipt and keep 7 as the last confirmed revision. Recover the original attempt before considering replacement. Unknown liveness never justifies a restart.
