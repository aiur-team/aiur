# Questions or commands

No synchronous operator decision is required to begin implementation planning. The issue already accepts the Linux bubblewrap direction and defines the phases.

Executor startup checks:

1. Refresh `main` and confirm the researched commit; inspect `git status` and ticket/PR state before implementation.
2. Resolve G-01 from the repository's supported host matrix and CI runners; preserve a fail-closed path for anything unverified.
3. Enumerate shipped worker models and required provider endpoints for AS-013; do not infer broad network access.
4. Read existing #5702, #5703 and #5953 state before assigning deferred work; this plan does not duplicate or alter those tickets.

No commands are queued for a live daemon. Manual host validation belongs to the Executor repository root; if unavailable to a ticket workspace, copy exact commands into the PR's `## Local tests` as `Post-deploy check: ...` and identify the required host/operator.
