defmodule Aiur.Instance.ObserverOwnershipTest do
  use Aiur.TestSupport

  alias Aiur.Identity
  alias Aiur.Identity.Machine
  alias Aiur.Instance
  alias Aiur.Instance.SweepFilter
  alias Aiur.Ownership.{Record, View}
  alias Aiur.PRLifecycle.HealthScanner

  @repo "owner/repo"
  @peer_gateway String.duplicate("a", 26)

  setup do
    path = Workflow.workflow_file_path()
    write_workflow_file!(path, tracker_kind: "github", tracker_repo: @repo)
    write_workflow_file_atomic!(path, File.read!(path) <> "\ninstance:\n  ownership: github\n")
    :ok = WorkflowStore.force_reload()
    start_supervised!(View)
    :ok
  end

  @tag :tmp_dir
  test "a durable local owner is eligible for observer actions during a lease store outage", %{tmp_dir: dir} do
    keys = for key <- [:boot_result, :boot_context], do: {{Machine, key}, :persistent_term.get({Machine, key}, :missing)}
    lease_config = Application.fetch_env(:aiur, :lease_database_url)
    instance_key = System.get_env("AIUR_INSTANCE_KEY")

    on_exit(fn ->
      for {key, value} <- keys do
        if value == :missing, do: :persistent_term.erase(key), else: :persistent_term.put(key, value)
      end

      Aiur.TestSupport.restore_app_env(lease_database_url: lease_config)
      restore_env("AIUR_INSTANCE_KEY", instance_key)
    end)

    System.put_env("AIUR_INSTANCE_KEY", "observer-test")
    {:ok, %{machine_id: gateway}} = Machine.ensure(dir: dir)
    {:ok, daemon} = Identity.instance_key()
    Application.put_env(:aiur, :lease_database_url, "postgres://unavailable.invalid/aiur")

    load([
      record("42", gateway, daemon),
      record("43", gateway, daemon <> "-peer"),
      record("44", @peer_gateway, daemon),
      record("pr-44", gateway, daemon)
    ])

    refute Instance.skip?("42", [], :pr_health)
    assert Instance.foreign?(43, [])
    assert Instance.foreign?(44, [])
    refute Instance.foreign?(%Issue{identifier: "44", pr_head_ref: "feature"}, [])
    assert Instance.foreign?(42, [], %Aiur.Config.Schema.Instance.Ignore{tickets: [42]})
  end

  test "an unloaded view skips ticket actions and records the skip" do
    before = Instance.ignored_count()

    assert Instance.skip?("#{@repo}#42", [], :merge_transition)
    assert Instance.ignored_count() == before + 1
    refute Instance.skip?(nil, nil, :executor_decision_alert)

    load([%{record("42", @peer_gateway, "peer") | state: "released", reason: "release"}])
    refute Instance.foreign?("#{@repo}#42", [])
    refute Instance.foreign?(43, [])
  end

  test "the Executor sweep filters an idle peer-owned ticket with empty ignore rules" do
    load([record("42", @peer_gateway, "peer")])

    snapshot = %{
      tickets: [%{number: 42}, %{number: 43}],
      pull_requests: [%{number: 12, issue_number: 42}, %{number: 13, issue_number: 43}]
    }

    filtered = SweepFilter.own(snapshot)
    assert filtered.tickets == [%{number: 43}]
    assert filtered.pull_requests == [%{number: 13, issue_number: 43}]
  end

  test "PR health skips a peer-owned watched PR using its PR ownership key" do
    load([record("pr-42", @peer_gateway, "peer")])
    pr = %{"number" => 42, "head" => %{"ref" => "feature"}, "user" => %{"login" => "merger"}}
    unowned = put_in(pr["number"], 43)

    assert {[^unowned], []} = HealthScanner.evaluate([pr, unowned], 24, DateTime.utc_now(), ["merger"])
  end

  defp load(records) do
    entries = Enum.map(records, &{&1.ticket, &1})
    :ok = View.replace_all(@repo, entries, DateTime.utc_now())
  end

  defp record(ticket, gateway, daemon) do
    {:ok, record} =
      Record.new(%{
        repo: @repo,
        ticket: ticket,
        state: "owned",
        gateway_id: gateway,
        gateway_label: "gateway",
        daemon_key: daemon,
        epoch: 1,
        previous_epoch: 0,
        actor: %{kind: "daemon", id: daemon},
        reason: "dispatch",
        at: DateTime.to_iso8601(DateTime.utc_now())
      })

    record
  end
end
