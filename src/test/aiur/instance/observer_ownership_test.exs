defmodule Aiur.Instance.ObserverOwnershipTest do
  use Aiur.TestSupport

  alias Aiur.Identity
  alias Aiur.Identity.Machine
  alias Aiur.Instance
  alias Aiur.Instance.SweepFilter
  alias Aiur.Ownership.View
  alias Aiur.PRLifecycle.HealthScanner

  @repo "owner/repo"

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
      {"#{@repo}#42", owner(gateway, daemon)},
      {"#{@repo}#43", owner(gateway, daemon <> "-peer")},
      {"#{@repo}#44", owner("peer", daemon)},
      {"#{@repo}#pr-44", owner(gateway, daemon)}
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

    load([{"#{@repo}#42", %{owner("peer", "peer") | state: "released"}}])
    refute Instance.foreign?("#{@repo}#42", [])
    refute Instance.foreign?(43, [])
  end

  test "the Executor sweep filters an idle peer-owned ticket with empty ignore rules" do
    load([{"#{@repo}#42", owner("peer", "peer")}])

    snapshot = %{
      tickets: [%{number: 42}, %{number: 43}],
      pull_requests: [%{number: 12, issue_number: 42}, %{number: 13, issue_number: 43}]
    }

    filtered = SweepFilter.own(snapshot)
    assert filtered.tickets == [%{number: 43}]
    assert filtered.pull_requests == [%{number: 13, issue_number: 43}]
  end

  test "PR health skips a peer-owned watched PR using its PR ownership key" do
    load([{"#{@repo}#pr-42", owner("peer", "peer")}])
    pr = %{"number" => 42, "head" => %{"ref" => "feature"}, "user" => %{"login" => "merger"}}
    unowned = put_in(pr["number"], 43)

    assert {[^unowned], []} = HealthScanner.evaluate([pr, unowned], 24, DateTime.utc_now(), ["merger"])
  end

  defp load(entries), do: :ok = View.replace_all(entries, DateTime.utc_now())
  defp owner(gateway, daemon), do: %{gateway_id: gateway, daemon_key: daemon, epoch: 1, state: "owned"}
end
