# Workflow optimizer

| Key | Type | Default | Controls | <!-- generated-reference:config-optimizer -->
| --- | --- | --- | --- |
| `optimizer` | object | built-in defaults | Schedules a read-only optimization analysis. |
| `optimizer.cadence` | string | `weekly` | Analysis cadence in UTC: hourly, daily, or weekly. |
| `optimizer.enabled` | boolean | false | Starts a read-only optimization analysis on the configured cadence. |

```yaml
optimizer:
  enabled: true
  cadence: weekly
```

Restart Aiur after changing these settings. The scheduler starts one analysis
per UTC window and reviews the preceding complete window. Weekly windows start
on Monday at 00:00 UTC. The daemon needs Node.js 22.18 or later.

The local worker analyzes retained workflow events, build and test results,
stall and overlap findings, flaky-test records, and resource samples. Reports
identify missing evidence. Machine-wide telemetry is omitted in projects mode
because its worker samples have no project attribution. The optimizer can run
without an Executor or hourly meta logs.

Read `optimizer/reports.json` in the project's Decision state directory. It
uses the Status Report skill's `reports.json` format. Open Aiur Commands to
review the evidence, estimated benefit, effort, risk, and owner for each
recommendation.

Only a direct operator answer can approve it. Approval
authorizes the named owner to implement the proposal. The worker's writes
are limited to analysis state, reports, and approval requests.

After the approved change is live, add its deployment time to
`optimizer/shipments.json` in the same directory. Preserve existing entries.
Use the Command ID and UTC deployment time. If an Aiur Experiment measures
the claimed benefit, include its ID and the metric key from its result.

```json
{
  "dec_0123456789abcdef": {
    "shipped_at": "2026-11-27T10:15:00Z",
    "experiment_id": "review-sweep",
    "experiment_metric": "ready_to_review_minutes"
  }
}
```

Later reports use the linked Experiment result when available. Otherwise
they compare the proposal's recorded baseline and target against a full
post-deployment window with enough comparable observations.
