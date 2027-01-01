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
