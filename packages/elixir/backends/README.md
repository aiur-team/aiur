# Aiur backends

Add `{:aiur_backends, path: "/path/to/packages/elixir/backends"}` to a Mix
project. The package uses Elixir and Erlang versions pinned in the repository's
`mise.toml`. It starts without the Aiur daemon.

- `Aiur.Config.WorkflowFile.load/1` reads an explicit YAML file and resolves
  its prompt, hooks, prewarm and alerts paths. The daemon applies global skill
  inheritance, environment resolution, typed settings validation and reload
  policy in its workflow and config layers.
- `Aiur.GitHub.IssueReader.fetch_by_ids/2` reads and normalizes issues given a
  repository, label prefix and transport. The transport owns credentials,
  quota, caching and HTTP. The daemon supplies its governed request function
  and continues to own dispatch authorization, write receipts and webhook
  reconciliation. Consumers provide a policy for ambiguous state labels.
- `Aiur.Linear.Backend.fetch_candidate_issues/3` and the issue-state reads
  take explicit tracker settings. The client handles GraphQL, pagination and
  normalization. Supply the API token from your application's secret store.
- `Aiur.Events.TopicExchange` routes events to the consumer's own subscriptions.
  `Aiur.Events.EventCounter` reserves IDs at a caller-owned path and
  `Aiur.Events.Journal` appends and replays records. Use one counter process per
  state file. The consumer owns supervision, subscription registration and
  replay timing.

The [example](examples/local_host/test/backend_consumer_test.exs) uses
fixture transports and a temporary event journal. Run
`bash scripts/check-backends-consumer.sh` from the repository root to build and
exercise the example with only this package on its dependency path.
