# Questions or commands

Answered: operator decision `dec_1b71c285a245ec22` (2026-12-02) chose the configured-origin egress rule, recorded as DEC-007. The issue already accepts the Linux bubblewrap direction and defines the phases.

Executor startup checks:

1. Refresh `main` and confirm the researched commit; inspect `git status` and ticket/PR state before implementation.
2. Resolve G-01 from the repository's supported host matrix and CI runners; preserve a fail-closed path for anything unverified.
3. AS-013 applies DEC-007: allow only the exact HTTPS origins configured for the dispatched provider; do not infer broad network access.
4. Read existing #5702, #5703 and #5953 state before assigning deferred work; this plan does not duplicate or alter those tickets.

No commands are queued for a live daemon. Manual host validation belongs to the Executor repository root; if unavailable to a ticket workspace, copy exact commands into the PR's `## Local tests` as `Post-deploy check: ...` and identify the required host/operator.
