defmodule Aiur.Webhooks.ConfiguredOutageTest do
  use Aiur.TestSupport

  alias Aiur.Webhooks.{IntervalPolicy, ModeRegistry, Status}

  @repo "owner/webhook-outage"

  test "a repo from the workflow raises one attention when it sees activity without deliveries" do
    path = Aiur.Workflow.workflow_file_path()
    File.write!(path, "\nwebhooks:\n  repos: [#{@repo}]\n  silence_threshold_seconds: 42\n", [:append])
    Aiur.Workflow.set_workflow_file_path(path)
    now = DateTime.utc_now()
    registry = start_registry(configured_at: now)

    assert ModeRegistry.silence_threshold_ms(registry) == 42_000
    assert Status.line(ModeRegistry.list(registry), now) == "WEBHOOKS owner/webhook-outage last delivery never"

    ModeRegistry.record_activity(@repo, server: registry, at: now)
    assert {:ok, []} = ModeRegistry.sweep(registry, DateTime.add(now, 41, :second))
    refute_received {"webhook.never_delivered", _message, _opts}
    assert {:ok, []} = ModeRegistry.sweep(registry, DateTime.add(now, 43, :second))
    assert_received {"webhook.never_delivered", message, opts}
    assert message =~ @repo
    assert opts[:needs_attention]
    assert opts[:reason] =~ "tunnel"

    assert {:ok, []} = ModeRegistry.sweep(registry, DateTime.add(now, 80, :second))
    refute_received {"webhook.never_delivered", _message, _opts}
  end

  test "a delayed relay does not restore widened polling after a corroborated delivery gap" do
    now = DateTime.utc_now()
    registry = start_registry(configured_repos: [@repo], silence_threshold_ms: 30_000)
    ModeRegistry.record_delivery(@repo, server: registry, at: now)
    ModeRegistry.record_activity(@repo, server: registry, at: DateTime.add(now, 45, :second))
    assert {:ok, [@repo]} = ModeRegistry.sweep(registry, DateTime.add(now, 60, :second))

    ModeRegistry.record_delivery(@repo, server: registry, at: DateTime.add(now, 5, :second))
    assert IntervalPolicy.poll_interval_ms(5_000, @repo, server: registry, widen_factor: 2.0) == 5_000
    assert Status.line(ModeRegistry.list(registry), DateTime.add(now, 60, :second)) =~ "last delivery 55s ago"
    assert_received {"webhook.degraded", message, opts}
    assert message =~ @repo
    assert opts[:needs_attention]
  end

  defp start_registry(opts) do
    parent = self()

    start_supervised!({ModeRegistry, [name: __MODULE__, sweep_interval_ms: 600_000, alert_fun: fn name, msg, opts -> send(parent, {name, msg, opts}) end] ++ opts})
  end
end
