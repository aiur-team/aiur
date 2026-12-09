# Validation and review

**Reviewed pack SHA:** draft; no approval SHA is frozen.  
**Research baseline:** `aa6db13097b1f0c983545675249350d48f3312ba`.  
**Promotion:** not performed; ticket creation authority not granted.

## Mechanical validation

- `python3 .claude/skills/aiur-build/scripts/validate_build_order.py docs/plans/2026-12-01-agent-sandbox/build-order.json` → 0 errors, 0 warnings.
- `python3 .claude/skills/aiur-build/scripts/render_build_order_review.py --build docs/plans/2026-12-01-agent-sandbox/build-order.json --out docs/plans/2026-12-01-agent-sandbox/graph-review.md` → pack-walk review rendered; tracker and progress sources correctly marked unknown.
- Unique logical ticket IDs: 16; all are reachable from capstone AS-016 through hard dependencies.
- Product feature partition: one proposed feature `agent-sandbox` includes all 16 tickets once. Tracker IDs and live collection membership are absent by design.
- No standalone Build Order root is proposed.

## Wave profile and critical path

Hard-dependency antichain widths (phase: ticket count): `1: 4, 2: 5, 3: 1, 4: 3, 5: 2, 6: 1`. The widest phase has 5 parallel tickets; those waits are capacity only except the explicit gates G-01/G-02.

Critical path by longest predecessor depth: `AS-001 → AS-006 → AS-010 → AS-011 → AS-013 → AS-016`. This is the integration spine; phase hints are dependency-derived presentation levels, not global barriers.

## Adversarial document review

- **Coherence:** All ASR-001–ASR-014 requirements map to an executable member; package contract, security boundaries, jail wiring and capstone are explicit.
- **Feasibility:** Package contract precedes integrations; Linux and macOS jail work can proceed independently after the shared contract; local/SSH/REPL integration has one owner. Host capability matrix and provider allowlist are explicit pre-promotion gates.
- **Security:** Credentials, merge authority, hook endpoint, review tools, profile mounts and egress have separate acceptance. The default path is fail-closed.
- **Scope:** VM, model proxy and unrelated future broker expansion remain deferred; the narrow daemon socket is included only because it is part of the accepted jail boundary.
- **Finding:** Operational host smoke is manual and cannot be claimed by worker CI. AS-016 assigns the exact check to the Executor: `Post-deploy check: From the Aiur repository root, run scripts/aiurdev with normal configuration (no --test flags); dispatch a disposable ticket using default jail; open its agent chat in the real TUI; ask the agent to create sandbox-smoke.txt in its assigned checkout and check whether $HOME/.aiur is readable; confirm workspace write succeeds and the private path check is denied; stop the worker and Aiur session (operator: Aiur Executor on a supported Linux host with bubblewrap).` Put this under `## Local tests` in the PR body when the issue workspace cannot perform it; do not claim it ran there.

## Discovery policy and end condition

Acceptance blockers return to the owning ticket. Review findings return to the owner. Nice-to-haves go to the empty deferred ledger and require triage; do not create new work during execution without a plan-version update and approval. Feature completion requires all 16 members merged, docs updated, required CI green, and Executor-owned real-host proof.
