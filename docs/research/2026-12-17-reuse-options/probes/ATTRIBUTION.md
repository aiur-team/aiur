# Which operation used the shared counter?

**21 December 2026, research replay.** A counter can move by one whether the operation under test is correct or broken. The answer depends on who requested the ID. For an operation that may delegate, looking only at the original process can miss the error too.

## What failed

[Coverage partition 1](https://github.com/aiur-team/aiur/actions/runs/50695611565/job/156433684389) on [the website change](https://github.com/aiur-team/aiur/commit/a854e53f215d03f5bc0664d34044d6dedb0971ad) used seed `172014` and a maximum of eight concurrent ExUnit cases. The [test][test] observed delivery with the supplied ID. Its final check failed because the shared counter was one higher. The job classified the failure as new. The log does not identify the allocator. Preserve the failure and leave the cause open.

[Ordinary publication][publisher] asks for a new ID. The persisted path accepts an existing one. [IdGenerator][generator] defaults to a shared server. Both [peek and allocation][counter] use it. No changes to these files were in the PR.

## Four controlled schedules

The [probe](attribution.exs) loads the pinned publisher, exchange, metadata and counter modules. It checks the same topic, recipient count, question and supplied ID in every case. The real exchange sends to the subscriber. Two injected extra calls model a wasteful operation around the unchanged publisher.

| Who took a new ID? | Counter | Calls by the original process | Calls owned by this operation | Expected decision on reuse |
| --- | --- | ---: | ---: | --- |
| Nobody | 40 → 40 | 0 | 0 | Pass |
| Independent worker after delivery | 40 → 41 | 0 | 0 | Pass |
| Caller before sending | 40 → 41 | 1 | 1 | Fail |
| Child on the caller's behalf | 40 → 41 | 0 | 1 | Fail |

Every delivery used `999999`. The last three rows have identical totals. The second and fourth also agree on the original process. No decision based only on either observation can classify both correctly. The test harness knows which task it delegated and waits for each worker before reading the counter again.

## Use the smallest reliable check

1. Give the case a private resource if a shared one adds no relevant behavior. Check the expected delivery and any extra allocations separately.
2. When sharing is the requirement, make an unrelated operation succeed during the check. Use an existing receipt or trace at the resource to associate effects with the action and its delegated work. Inject the same effect on behalf of the action and require failure.
3. If attribution or completion is missing, the operation-specific guarantee stays **unverified**. A failed required job stays **failed**. Keep its first result and diagnose the check without overriding policy.

For the [dashboard](../../2026-12-15-aiur-v1-component-review/implementation/components/BO-48.md), open a saved view while an unrelated sync spends a GitHub request. Count reads caused by the view, including any refresh it delegates. Use the account total separately for quota protection. The [paired meter](../../2026-12-15-aiur-v1-component-review/implementation/integration/METER.md) tests this distinction with a fake transport. Keep this instrumentation in the fixture.

## Reproduce

Run in a separate Elixir process with a trusted local Aiur clone containing [the pinned V0 base][base]. The V1 checkout needs no V0 runtime. From its root, pass the path to that other clone.

```sh
elixir docs/research/2026-12-17-reuse-options/probes/attribution.exs /path/to/aiur
```

Observed on Elixir 1.18.3 and OTP 27. Output tuples contain the schedule, initial and final values, all allocations, direct allocations and owned allocations. The probe requires all four tuples. It uses an in-memory store, a fixed clock and a placeholder encoding protocol that raises on use. It skips application startup, disk durability and external history. This demonstrates ambiguous evidence, without identifying the cause of the original failure or establishing a flake rate. The V1 package still needs its own tests.

[base]: https://github.com/aiur-team/aiur/tree/0d67c097abd1b1e69b71cda7720bc692c67d22e8
[test]: https://github.com/aiur-team/aiur/blob/0d67c097abd1b1e69b71cda7720bc692c67d22e8/src/test/aiur/events/publisher_persisted_test.exs#L13-L25
[publisher]: https://github.com/aiur-team/aiur/blob/0d67c097abd1b1e69b71cda7720bc692c67d22e8/src/lib/aiur/events/publisher.ex#L160-L199
[generator]: https://github.com/aiur-team/aiur/blob/0d67c097abd1b1e69b71cda7720bc692c67d22e8/src/lib/aiur/events/id_generator.ex#L14-L29
[counter]: https://github.com/aiur-team/aiur/blob/0d67c097abd1b1e69b71cda7720bc692c67d22e8/packages/elixir/backends/lib/aiur/events/event_counter.ex#L137-L164
