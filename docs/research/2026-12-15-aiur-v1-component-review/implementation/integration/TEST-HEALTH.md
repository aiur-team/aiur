# Keeping main healthy while agents add code

**19 December 2026 · Research only.** Start with one high-impact decision whose wrong answer can hide many failures. For an automatic change to a quarantine, the evidence must cover every test that the change will affect. Use a [formal check](VERIFICATION.md) for that rule. Keep real CI results for the tests themselves.

## An Aiur counterexample

I checked the [V0 ExUnit list][entries] against the [repository selector][selector] at [the reviewed revision][base]. **17 exclusion rows under 13 tracking issues selected 26 test locations.** One [module-wide exclusion][wildcard] covers ten locations. Eleven rows covering eleven locations under seven issues had reached their expiry date. This is a snapshot of configured exclusions, without a claim that those tests still fail or that flakiness is growing.

I fetched the tracking issues separately on 19 December. GitHub reported [#8475](https://github.com/aiur-team/aiur/issues/8475) closed as completed. The other twelve were closed as not planned. None was open. Archival can explain a closure. Check for a successor or a merged repair before assuming either active ownership or a fix.

| Closed as not planned | Tracking issues |
| --- | --- |
| Reached expiry | [6232][i6232], [6609][i6609], [7291][i7291], [7539][i7539], [8464][i8464], [8693][i8693] |
| Future expiry | [5564][i5564], [6070][i6070], [6144][i6144], [6227][i6227], [6345][i6345], [6538][i6538] |

The [normal test run][exclude] filters listed cases. A [nonblocking job][nightly] runs them separately. The [lifter][expiry] already checks expired entries. [Closure alone][closed] does not suffice. The distinction that matters is the unit of change.

- The [nightly reader][reader] can return individual failures with a success fallback for other tests. A fallback does not explicitly attest that each test ran.
- On the expiration path, [one entry with three successful observations][decision] can request a lift by **ticket number**. The [ordinary removal path][file] proposes deleting the entire ticket file in a PR.
- I used [both entries of #8464][two] and three synthetic nights with the second test explicitly failing each time. The first test still triggered the ticket-wide callback. Three fully green nights triggered the same callback. Three unknown nights without named failures did not. I stopped at that call. This shows a scope mismatch in the proposal. It establishes no real nightly outcome, deletion or merge.

**Acceptance rule.** If a change affects two entries, either supply qualifying evidence for both or narrow the proposed change. Refresh the file revision and exact test selection before acting. Missing evidence, a skipped member, a newly added wildcard match or an unexpired sibling must prevent an automatic full-file lift. [Lean model and differential replay](../../../2026-12-17-reuse-options/probes/LIFT.md).

## Which failures need other work?

| Historical evidence | First response |
| --- | --- |
| [Persisted event on #9386](../../../2026-12-17-reuse-options/probes/ATTRIBUTION.md) delivered the expected ID but a shared counter advanced. The allocator in CI is unknown. | Isolate the resource or observe the operation and its delegated effects. Replay a legal competing allocation and a forbidden child allocation. Both advance the same counter. Preserve the failed job. |
| [Aiur #6345][i6345] saw capability revision 24 versus 25. The [renderer][renderer] and [test][test] read the report separately. | Supply one controlled snapshot. Then test a change of revision explicitly. Keep the assertion on the returned revision. |
| [Aiur #6609][i6609] failed twice under coverage. [Eight writers][writers] start on a barrier. | Replay a controlled writer schedule, then compare under matched load. Check the monotonic update rule separately. A proof of sequential arithmetic leaves the actual interleaving open. |
| [Aiur #7241][again] followed [#7139][first]. [Several tests][groups] also failed across different merge groups. | Preserve seeds, lifecycle events, test order, fixture ownership and process cleanup. Test alone, then after the preceding workload. Do not launch a repair per PR for a shared failure. |
| [OGM Core](OGM-THROUGHPUT.md) recorded 102.77 red hours in 184. Opening failures included a [Chromium provisioning error][setup] and [an unavailable executable][cli]. [#3059][focus] addressed focus restoration and a readiness race. | Test runner prerequisites before spending agent time on product code. Synchronize on real readiness. Check focus in a real browser. An opening failure cannot explain every hour in the interval. |

For agent-authored tests, preserve the [existing counterexample discipline][discipline]. Show the smallest wrong behavior that fails the check, then restore the change and verify the outcome. Reuse an existing assertion when it already covers the behavior. Avoid repeating production logic in the expected answer. Use controlled fixtures and retain a meaningful consumer check. Explicitly label characterization tests.

For a shared failure, [Main Branch Health](../components/BO-06.md) identifies the tested tip and policy. [CI Diagnosis](../components/BO-34.md) compares the exact integration input, job and attempt, preserving [unknown or mixed evidence][digest]. A [matching failure then success][flake] supports suspicion. It cannot authorize skipping a required check. Keep the original failure visible. Compare against the base before [bisecting](BISECT.md). [Intake](../components/BO-08.md) reuses one repair and [Scheduler](../components/BO-30.md) reserves room for it. Recheck the fresh candidate before [landing](../components/BO-11.md).

Require owner authorization for any narrowing of required coverage. Keep a temporary exception scoped, visible, separately exercised, with an active repair and expiry. On expiry, require review of missing evidence or continuing failures. Never silently renew, automatically quarantine a required check or infer recovery from a closed issue. [OGM #3085][ogmq] shows separately running six identified browser pairs.

## Replay from the repository root

V0 evidence only. These commands describe the original checkout. V1 replays saved examples in TypeScript and requires neither interpreter. The first block recounts configured exclusions using the historical cutoff. Issue status is a separate GitHub observation. The second uses Elixir 1.18.3 with OTP 27 and the unmodified lifter. Its callback deliberately interrupts processing before any write.

```sh
python3 -B - <<'PY'
from datetime import date
import runpy
p = runpy.run_path("scripts/run-quarantined-tests.py")
day = date(2026,12,19)
read, select = p["listed_entries"], p["selectors"]
rows = read(today=day)
for subset in [rows, [r for r in rows if date.fromisoformat(r[3]) <= day], [r for r in rows if r[1]=="*"]]:
    print(len(subset), len(set(r[2] for r in subset)), len(select(listed=subset)))
PY
```

```sh
elixir -e '
Code.compiler_options(no_warn_undefined: :all)
for f <- ~w(test_quarantine landing_watch/quarantine_dir landing_watch/quarantine_nightly_results landing_watch/quarantine_lifter),
  do: Code.require_file("src/lib/aiur/#{f}.ex")
rows = File.read!("src/test/quarantine.d/8464.txt")
{:ok, [a,b]} = Aiur.TestQuarantine.parse(rows)
true = a.ticket == b.ticket
failure = %{b.module <> " :: " <> b.name => :failure}
stop = {:error, {:would_lift, 8464}}
for {fallback, failures, expected} <- [{:unknown,%{},:ok}, {:success,%{},stop}, {:success,failure,stop}] do
  report = %{fallback: fallback, failures: failures}
  ^expected = Aiur.LandingWatch.QuarantineLifter.lift_expired(
    today: ~D[2026-12-19],
    test_quarantine_contents_fun: fn _ -> {:ok, rows} end,
    nightly_quarantine_results_fun: fn _ -> {:ok, List.duplicate(report, 3)} end,
    quarantine_lift_fun: fn id, _ -> {:error, {:would_lift, id}} end)
  IO.inspect({fallback, map_size(failures), expected})
end'
```

[base]: https://github.com/aiur-team/aiur/tree/7d439b730386fd73a7b2a322912acb2931861850
[entries]: https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/quarantine.d
[selector]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/scripts/run-quarantined-tests.py#L105-L125
[wildcard]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/quarantine.d/6144.txt
[two]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/quarantine.d/8464.txt
[exclude]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/test_helper.exs#L63-L87
[nightly]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.github/workflows/ci.yml#L311-L320
[expiry]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/landing_watch/quarantine_lifter.ex#L51-L79
[closed]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/landing_watch/quarantine_lifter.ex#L187-L202
[reader]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/landing_watch/quarantine_nightly_results.ex#L56-L85
[decision]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/landing_watch/quarantine_lifter.ex#L101-L117
[file]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/landing_watch/quarantine_lifter.ex#L295-L319
[renderer]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur_web/capability_error.ex#L5-L16
[test]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur_web/capability_error_test.exs#L5-L17
[writers]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/github/resource_store/merge_test.exs#L30-L87
[again]: https://github.com/aiur-team/aiur/issues/7241
[first]: https://github.com/aiur-team/aiur/pull/7139
[groups]: https://github.com/aiur-team/aiur/issues/4798
[setup]: https://github.com/its-everdred/open-game-maker/actions/runs/48931514482/job/150494672965
[cli]: https://github.com/its-everdred/open-game-maker/actions/runs/49060649864/job/150951906207
[focus]: https://github.com/its-everdred/open-game-maker/pull/3059
[ogmq]: https://github.com/its-everdred/open-game-maker/pull/3085
[discipline]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/AGENTS.md#tests-must-fail-without-the-production-change-they-guard
[digest]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/ci/failure_digest.ex#L80-L102
[flake]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/native/flake_policy.rs#L7-L32
[i5564]: https://github.com/aiur-team/aiur/issues/5564
[i6070]: https://github.com/aiur-team/aiur/issues/6070
[i6144]: https://github.com/aiur-team/aiur/issues/6144
[i6227]: https://github.com/aiur-team/aiur/issues/6227
[i6232]: https://github.com/aiur-team/aiur/issues/6232
[i6345]: https://github.com/aiur-team/aiur/issues/6345
[i6538]: https://github.com/aiur-team/aiur/issues/6538
[i6609]: https://github.com/aiur-team/aiur/issues/6609
[i7291]: https://github.com/aiur-team/aiur/issues/7291
[i7539]: https://github.com/aiur-team/aiur/issues/7539
[i8464]: https://github.com/aiur-team/aiur/issues/8464
[i8693]: https://github.com/aiur-team/aiur/issues/8693
