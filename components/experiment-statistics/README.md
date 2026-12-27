# Recompute a frozen result

**B’s sample median is 1 ms lower. There is no winner.** This synthetic worksheet measures editor load time once on each of four independent devices. A is the baseline, B the candidate. The plan requires at least three devices per group. Each group has only two.

## Frozen inputs

Save these two files in one empty directory. The assignments, five-millisecond cutoff, direction and single primary comparison were fixed before looking at the observations. Omit the optional `annotations.json` for this example.

### `spec.json`

```json
{
  "experiment_id": "load-v1",
  "design": "independent-two-group",
  "assignments": { "A": ["a1", "a2"], "B": ["b1", "b2"] },
  "cutoff_ms": 5,
  "min_samples": 3,
  "primary_metrics": ["load"],
  "metrics": [
    {
      "id": "load", "kind": "duration", "unit": "ms",
      "method": "sample median", "direction": "lower_is_better"
    }
  ]
}
```

### `snapshot.json`

```json
{
  "experiment_id": "load-v1",
  "groups": ["A", "B"],
  "metrics": {
    "load": {
      "kind": "duration",
      "rows": [
        { "unit_id": "a1", "group": "A", "value": 2, "censored": false },
        { "unit_id": "a2", "group": "A", "value": 4, "censored": false },
        { "unit_id": "b1", "group": "B", "value": 1, "censored": false },
        { "unit_id": "b2", "group": "B", "value": 3, "censored": false }
      ]
    }
  }
}
```

## Check the arithmetic

Match each row to its assigned group by `unit_id`. All four loads finished. With two values, the sample median is the midpoint of the sorted pair. Using the first time half the devices finished would give 2 ms and 1 ms, a different measure.

| Group | Observed / assigned | Sample median |
| --- | --- | --- |
| A | 2 / 2 | (2 + 4) / 2 = 3 ms |
| B | 2 / 2 | (1 + 3) / 2 = 2 ms |

The observed change is **B − A = 2 − 3 = −1 ms**. Lower is better, but both counts fall below the frozen minimum of three. Report insufficient observations and keep the result descriptive. A matching recomputation cannot authorize a win.

Try removing `b2` from a copy of the snapshot. Its assignment remains, so B has incomplete coverage. If instead it timed out at 5 ms, keep its row with `value: 5` and `censored: true`. Withhold the sample median in either case. Never count a timeout as a completed load.

## Recompute and compare

This is the contract for the [planned TypeScript reader](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-61.md#v1-61-b). The example defines its expected behavior. From the V1 checkout, `node --test --test-isolation=none docs/formal/BO-61.mts` runs the reference checks on their own embedded data.

Give the reader the directory as `dir`. Use the same design and complete comparison family both times.

```ts
const sample = { dir, design: 'independent-two-group' as const, family: ['load'] }
const result = await analyzeFrozen({ ...sample, check: false })
// Save a successful result as result.json before checking it.
const checked = await analyzeFrozen({ ...sample, check: true })
```

Check mode compares the entire stored result, including input hashes, at full precision. It never writes or repairs a file.

| Check | Expected outcome | Adapter exit |
| --- | --- | --- |
| Same body, even if only `generated_at` changed | Match | 0 |
| Stored change edited from −1 to −0.9999999 ms | `mismatch` | 1 |
| Empty directory, missing `spec.json` or missing `snapshot.json` | `invalid_input` | 2 |

An unsupported method returns `unavailable` with no estimate. Restore the frozen inputs and original result before repeating the check.
