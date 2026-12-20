# Can two apps share a review control?

**Local evidence, 16 December 2026.** A game editor and a newsroom can supply their own vocabulary, recommendation and response destination to the same V0 controls. Two details need explicit treatment in V1. The user needs to see what waits. The host needs to know when it can discard a draft.

## Reproduce

These are archived V0 packages. Use the separate [publication checkout](https://github.com/aiur-team/aiur/tree/b3200befeb4a3c602ab83b6c0fa8295334922ffe) only when revisiting this experiment. For a V1 change start from the recorded cases below.

From the repository root, use Node 24. The [probe](host-probe.mjs) imports each local package's default public entry point. No install, provider, live account, service or network is needed.

```sh
node docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/steering/host-probe.mjs
node --test --test-isolation=none packages/aiur-commands/test/*.test.mjs \
  packages/aiur-conversation/test/thread-controller.test.mjs \
  packages/aiur-conversation/test/composer-controller.test.mjs
```

On [be7cbcf](https://github.com/aiur-team/aiur/commit/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546) with Node 24.22.3 the probe passed and all 37 selected package tests passed. It pins the observations below, including two undesirable outcomes. Revisit them when either package changes.

## Same IDs, different meanings

Both synthetic apps use ticket 42, decision `choice-7` at revision 2 and thread position 1, each with its own controllers and in-memory callbacks.

| Fixture | Game editor | Newsroom |
| --- | --- | --- |
| Question | Where should the map go? | Which headline leads? |
| Recommendation supplied by host | Left | Interview |
| Local submit label | Choose layout | Choose story |
| Chat text | “approved” via simulated dictation | “approved” via typing |
| Explicit later answer | Right | Analysis |

Two messages generated **zero answer callbacks**. Calling [answer](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/aiur-conversation/src/thread-controller.mjs#L109-L119) explicitly invoked one callback per host with its own choice. In both cards, switching the recommendation moved the selected option. Removing answer permission from the projection removed the form.

**The cards use the same text for optional and required choices.** Flipping `blocking` inserted one HTML attribute. Removing `data-blocking="true"` restored byte-identical markup. Both say “Awaiting your answer”. A host can add explanatory text today. See the [V0 renderer](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/aiur-commands/src/render.mjs#L408-L425).

## When a preference message may be lost

The [composer](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/aiur-conversation/src/composer-controller.mjs#L146-L172) accepts a fulfilled callback as success. The [thread](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/aiur-conversation/src/thread-controller.mjs#L65-L89) reports failures in its result and state.

Returning the thread promise directly to the composer conflates those conventions.

| Simulated transport | What the composer received | Observed draft |
| --- | --- | --- |
| Reject directly in the composer callback | Rejected promise | Preserved |
| Reject inside the thread adapter | Resolved `false` | Cleared |
| Return `status: outcome_unknown` inside the thread adapter | Resolved `true` with unknown status in thread state | Cleared |

In both nested cases, retyping identical text reused the client request ID on that controller. Editing it generated a new ID. This shows why a host needs the delivery receipt before interpreting a correction as successfully recorded or retrying uncertain work.

## Use the existing tickets

- [V1-60-A](../../tickets/V1-60-A.md) can compare these three cases. Keep the draft until acceptance of the matching send. Preserve the retry identity on uncertainty and reconcile before a second effect. An accepted chat message still does not create a standing preference.
- [V1-15-C](../../tickets/V1-15-C.md) can show “The map stays left unless you change it” versus “Publishing the front page waits for your choice”. Use the actual required effect and the [revision the user saw](../../../audit/request-widget.mts). The host may supply the nouns.
- [V1-60-C](../../tickets/V1-60-C.md) can repeat both cases after switching projects during a delayed reply. Fail if “approved” changes a decision, the old reply clears the new draft, or removing the decision widget prevents ordinary chat.

**Limits.** This exercises `@aiur/commands` 0.1.0 rendering and `@aiur/conversation` 0.2.0 headless controllers. It does not run OGM, mount a browser, test real authorization, validate durable isolation or predict how an agent interprets taste. The callback composition is a test case. No claim about OGM's wiring or observed data loss follows.
