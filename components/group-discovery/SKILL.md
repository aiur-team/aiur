---
name: aiur
description: Find one approved operation for a task and check whether it works on this host. Use when the next action or its guide is unclear.
---

## Find one operation

Show the relevant work and one next step. If trusted evidence answers the question, answer it. If you know the approved guide, go directly to it. Treat the legacy `/aiur-tools discover` request like `/aiur` when that alias is available.

1. **Scope the task.** Use the approved project, target, revision and current stage. Ignore stale stage tags. Exclude other projects before matching, even for identical guide names. Prefer a native feature that gives the required proof.
2. **Resolve one entry.** Use the host’s approved offline catalog and installed versions. The [`findGuide` lookup](./catalog.ts) takes these, the host and a qualified operation or narrow query. Check that its `effect` matches the requested read, preview or change. Clarify ambiguous names. Stop on a mismatch, invalid or missing catalog, or no match.
3. **Check the guide.** Verify owner, client and version. Check the caller’s grants separately. Stop on denied or unknown access. Load the focused guide and its required pinned references once. Count unique bytes against the context budget. Recheck scope, pins and access on a new task, revision, session or host. Discard stale copies after a recipe change. Reuse the method with fresh inputs and independent proof where required.
4. **Return what applies.** Give the operation, availability, guide, prerequisites and expected proof. For an installed graph renderer, show its saved-file example. For a catalog-only or incompatible renderer, name the required version and host. Keep a verified local recipe readable. A missing or changed required helper blocks use. Skip absent optional peers.

Follow another link only for an unresolved need.

- For CI, use the approved [diagnosis guide](../ci-diagnosis/SKILL.md) when available. If the host declares `/aiur-pr-review ci`, use the same guide for direct and directory calls. Skip Queue.
- For a factory change, suggest `/aiur-improve` once if installed, even without Analytics. Skip it for product copy.
- Check Intake for a possible collision. Check Workflows for a real wait or split. Load recovery guidance only to resume an interrupted step. A standalone edit needs neither.

Discovery grants no permission to act. Never install, run checks, start work or modify the project during lookup.
