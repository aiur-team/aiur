# Host, fleet and operator exercises

[Plan](../../plans/2027-01-01-v1-work/README.md) · [Order and roles](../../plans/2027-01-01-v1-work/order.md) · [Live queue](../../product-review/queue/README.md)

**Research specification · January 1, 2027**

## Witness a real recovery

Keep one saved history. If the producer independently records end 4 and capture has producer sequences 1 and 3, a replay of 2 and 3 fills only 2. Sequence 4 remains missing. The journal position can differ from a producer sequence after replay. #9179 needs an independently saved producer end. #9183 displays stale and partial state. #9187 must carry the same gaps into the digest. A hidden Build row cannot prove that nothing happened.

For #9202, record project B's worker, attempt, limits, queue and grant before restarting A. #9206 must recover an interrupted pause at the original receiver. Do not construct a second call for a replacement machine. #9210 needs a working binding and agreement on source facts across CLI and Dashboard. The CLI can show a dated row while Dashboard hides a disconnected worker. Preserve simultaneous active, paused and blocked facts.

### Distinct remaining observations

- #9346 must recover the handoff without starting either child again. A pass without workers can establish an independent caller only.
- #9278 needs the earlier healthy digest and a served behavior. Missing input means held. A completely observed failed restore remains unresolved. A new deployment ID is insufficient.
- #9301 needs a saved target job, receipt, separate picture read and editor. The test-only path cannot provide an editor adapter or Gateway handler.
- #9314 needs the connection between pairing and project access. Distinguish refusal after revocation from temporary unavailability. #9317 recovers the sender’s record by handle and key with zero repeat sends. Even confirmed provider acceptance leaves recipient display unknown.
- #9343 keeps the full fleet, deferred devices and rollback requirements. A narrower January demonstration cannot close this exercise.

[Runtime and telemetry](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8291792499) · [Consumers](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8291883210) · [Editor and pairing](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8291944650)

## Issue index

The following questions belong to the existing order. Each reference opens the evidence, dependencies and individual checks. These decisions require the designated owner.

### Issue 9346

[#9346 · Executor fallback](../../plans/2027-01-01-v1-work/tickets/9346.md) · [Study](../../research/2027-01-01-v1-work/9346.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9346.md#worked-examples-and-acceptance)

**Operator** · Identify a pass after coordinator exit and both child attempts.

### Issue 9179

[#9179 · Run Telemetry](../../plans/2027-01-01-v1-work/tickets/9179.md) · [Study](../../research/2027-01-01-v1-work/9179.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9179.md#worked-examples-and-acceptance)

**Operator** · Locate an independent producer end and recover missing sequences.

### Issue 9202

[#9202 · Project Runtime](../../plans/2027-01-01-v1-work/tickets/9202.md) · [Study](../../research/2027-01-01-v1-work/9202.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9202.md#worked-examples-and-acceptance)

**Operator** · Identify both projects’ recorded state before restart.

### Issue 9206

[#9206 · Machine Gateway](../../plans/2027-01-01-v1-work/tickets/9206.md) · [Study](../../research/2027-01-01-v1-work/9206.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9206.md#worked-examples-and-acceptance)

**Operator** · Locate the receipt on the original gateway.

### Issue 9183

[#9183 · Run Snapshots](../../plans/2027-01-01-v1-work/tickets/9183.md) · [Study](../../research/2027-01-01-v1-work/9183.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9183.md#worked-examples-and-acceptance)

**Operator** · Fix the shared clock and saved position for comparison.

### Issue 9187

[#9187 · Analytics](../../plans/2027-01-01-v1-work/tickets/9187.md) · [Study](../../research/2027-01-01-v1-work/9187.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9187.md#worked-examples-and-acceptance)

**Operator** · Identify one cutoff for terminal, panel and MCP.

### Issue 9210

[#9210 · Fleet View](../../plans/2027-01-01-v1-work/tickets/9210.md) · [Study](../../research/2027-01-01-v1-work/9210.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9210.md#worked-examples-and-acceptance)

**Operator** · Identify binding and snapshot inputs for both views.

### Issue 9278

[#9278 · Release Manager](../../plans/2027-01-01-v1-work/tickets/9278.md) · [Study](../../research/2027-01-01-v1-work/9278.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9278.md#worked-examples-and-acceptance)

**Operator** · Identify the saved baseline and independent served check.

### Issue 9301

[#9301 · Editor preview](../../plans/2027-01-01-v1-work/tickets/9301.md) · [Study](../../research/2027-01-01-v1-work/9301.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9301.md#worked-examples-and-acceptance)

**Operator** · Identify the editor and saved capture before dispatch.

### Issue 9314

[#9314 · Device Pairing](../../plans/2027-01-01-v1-work/tickets/9314.md) · [Study](../../research/2027-01-01-v1-work/9314.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9314.md#worked-examples-and-acceptance)

**Operator** · Distinguish pairing, project access and revocation.

### Issue 9317

[#9317 · Push Relay](../../plans/2027-01-01-v1-work/tickets/9317.md) · [Study](../../research/2027-01-01-v1-work/9317.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9317.md#worked-examples-and-acceptance)

**Operator** · Find the saved sender intent and provider count.

### Issue 9343

[#9343 · Fleet acceptance](../../plans/2027-01-01-v1-work/tickets/9343.md) · [Study](../../research/2027-01-01-v1-work/9343.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9343.md#worked-examples-and-acceptance)

**Operator** · Preserve the OGM baseline and both restore digests. Fleet held.
