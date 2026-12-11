# Gateway proof · ownership

Recorded 2026-12-10T17:41:19.919Z. 0/10 checks passed.

| Test | Result | Evidence |
| --- | --- | --- |
| input | FAIL | Capture file missing, unreadable or invalid JSON. |
| R0 | FAIL | Same build, distinct gateways, GitHub ownership, and synchronized clocks. Capture missing. |
| R1 | FAIL | 30-minute soak with six tickets, two per gateway, and no duplicate runs, refs or PRs. Capture missing. |
| R1b | FAIL | Contested tickets have a single epoch-one claim. Capture missing. |
| R2 | FAIL | Both gateways dispatch during a store outage without duplicate work or ownership holds. Capture missing. |
| R2b | FAIL | Dispatch after restoration resumes within two poll intervals. Capture missing. |
| R3 | FAIL | Online gateway skips offline-owned probes while processing unowned work. Capture missing. |
| R3b | FAIL | Explicit transfer advances the epoch and the new owner dispatches. Capture missing. |
| R4 | FAIL | Overlapping rows are detected by the same counter used for the soak. Capture missing. |
| R0-live | FAIL | Both live daemons report the same build commit. Probe could not complete. |
