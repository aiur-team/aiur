defmodule Aiur.GitHub.StatusLabelsTest do
  use Aiur.TestSupport

  alias Aiur.Application, as: AiurApplication
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.GitHub.{Labels, StatusLabels, Tracker}
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger.StatusLabelSync
  alias Aiur.Workflow

  # Records label writes in the test process and serves the issue from it.
  defmodule Client do
    def fetch_issue_raw_conditional(_number, revalidate: true) do
      case Process.get(:issue) do
        nil -> {:error, :not_found}
        {state, labels} -> {:ok, %{"state" => state, "labels" => Enum.map(labels, &%{"name" => &1})}, :fresh}
      end
    end

    def update_issue_state(number, state), do: update_issue_state(number, state, [])

    def update_issue_state(_number, state, _opts) do
      {github_state, labels} = Process.get(:issue)
      kept = Enum.reject(labels, &(String.starts_with?(&1, "agent:") and not String.ends_with?(&1, ~w(:parked :queued :paused))))
      Process.put(:issue, {github_state, ["agent:" <> state | kept]})
      :ok
    end

    def add_label(number, label) do
      send(self(), {:add, number, label})
      {state, labels} = Process.get(:issue)
      Process.put(:issue, {state, labels ++ [label]})
      Process.get(:add_result, :ok)
    end

    def remove_label(number, label) do
      send(self(), {:remove, number, label})
      {state, labels} = Process.get(:issue)
      Process.put(:issue, {state, labels -- [label]})
      :ok
    end
  end

  describe "derive/3 maps every legacy label and marker" do
    test "workflow states" do
      expected = %{
        "todo" => "open",
        "rework" => "open",
        "in-progress" => "in_progress",
        "ci-wait" => "in_progress",
        "human-review" => "in_progress",
        "merging" => "in_progress",
        "error" => "blocked",
        "budget-exhausted" => "deferred",
        "done" => nil,
        "cancelled" => nil
      }

      assert Map.keys(expected) |> Enum.sort() == Enum.sort(Labels.state_suffixes())

      for {state, status} <- expected do
        assert StatusLabels.derive("open", ["agent:" <> state], "agent") == status, state
      end
    end

    test "hold markers defer, other markers and reasons leave the state's status" do
      for hold <- ~w(agent:parked agent:queued agent:paused needs-triage human:todo) do
        assert StatusLabels.derive("open", ["agent:todo", hold], "agent") == "deferred", hold
        assert StatusLabels.relevant?(hold, "agent")
      end

      for marker <- Labels.marker_labels("agent") ++ Labels.reason_modifier_labels("agent"),
          marker not in ~w(agent:parked agent:queued agent:paused) do
        assert StatusLabels.derive("open", ["agent:in-progress", marker], "agent") == "in_progress", marker
        refute StatusLabels.relevant?(marker, "agent")
      end

      assert StatusLabels.relevant?("Agent:CI-Wait", "agent")
      assert StatusLabels.derive("open", ["agent:todo", "agent:executor:kevin"], "agent") == "in_progress"
      assert StatusLabels.relevant?("agent:executor:kevin", "agent")
      refute StatusLabels.relevant?("status:open", "agent")
      refute StatusLabels.relevant?("complexity:3", "agent")
    end

    test "unlabelled, closed, foreign and contradictory issues" do
      assert StatusLabels.derive("open", [], "agent") == "deferred"
      assert StatusLabels.derive("closed", ["agent:todo"], "agent") == nil
      assert StatusLabels.derive("open", ["nuc:todo"], "agent") == nil
      assert StatusLabels.derive("open", ["agent:todo", "agent:rework"], "agent") == nil
    end

    test "an existing status label never feeds the derivation" do
      assert StatusLabels.derive("open", ["status:deferred", "agent:in-progress"], "agent") == "in_progress"
    end
  end

  describe "plan/3" do
    test "adds the derived label and removes every other status label" do
      assert StatusLabels.plan("open", ["agent:todo"], "agent") == {["status:open"], []}
      assert StatusLabels.plan("open", ["agent:todo", "Status:Open"], "agent") == {[], []}
      assert StatusLabels.plan("open", ["agent:ci-wait", "status:open", "status:closed"], "agent") == {["status:in_progress"], ["status:open", "status:closed"]}
      assert StatusLabels.plan("closed", ["agent:done", "status:in_progress"], "agent") == {[], []}
      assert StatusLabels.plan("open", ["nuc:todo", "status:in_progress"], "agent") == {[], []}
    end
  end

  describe "sync/3" do
    test "a state write then a sync leaves exactly the derived status label" do
      Process.put(:issue, {"open", ["agent:todo", "status:open"]})
      assert :ok = Client.update_issue_state("7", "in-progress")
      assert :ok = StatusLabels.sync("7", "agent", Client)
      assert_received {:add, "7", "status:in_progress"}
      assert_received {:remove, "7", "status:open"}
      assert {"open", labels} = Process.get(:issue)
      assert Enum.filter(labels, &StatusLabels.status_label?/1) == ["status:in_progress"]

      assert :ok = Client.update_issue_state("7", "human-review")
      assert :ok = StatusLabels.sync("7", "agent", Client)
      refute_received {:add, _, _}
    end

    test "a hold marker defers and its removal restores the status" do
      Process.put(:issue, {"open", ["agent:todo", "status:open", "agent:parked"]})
      assert :ok = StatusLabels.sync("7", "agent", Client)
      assert_received {:add, "7", "status:deferred"}
      assert_received {:remove, "7", "status:open"}

      assert :ok = Client.remove_label("7", "agent:parked")
      assert :ok = StatusLabels.sync("7", "agent", Client)
      assert_received {:add, "7", "status:open"}
      assert_received {:remove, "7", "status:deferred"}
    end

    test "a failed write is returned" do
      Process.put(:issue, {"open", ["agent:todo"]})
      Process.put(:add_result, {:error, :boom})
      assert {:error, :boom} = StatusLabels.sync("7", "agent", Client)
    end
  end

  describe "tracker.github.status_labels gate" do
    setup do
      prior = Application.get_env(:aiur, :github_client_module)
      Application.put_env(:aiur, :github_client_module, Client)
      Process.register(self(), StatusLabels.server())

      on_exit(fn ->
        if prior, do: Application.put_env(:aiur, :github_client_module, prior), else: Application.delete_env(:aiur, :github_client_module)
      end)
    end

    test "off by default: lifecycle writes queue no sync and make no status write" do
      write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
      refute GitHubConfig.status_labels?()

      Process.put(:issue, {"open", ["agent:todo", "status:open"]})
      assert :ok = Tracker.update_issue_state("7", "in-progress", [])
      assert :ok = Tracker.add_label("7", "agent:parked")
      assert :ok = Tracker.remove_label("7", "agent:parked")

      refute_received {:"$gen_cast", _}
      refute_received {:add, _, "status:" <> _}
      refute_received {:remove, _, "status:" <> _}
      refute StatusLabelSync in child_modules()
    end

    test "on: relevant lifecycle writes queue a sync without writing on the caller's path" do
      write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo", tracker_status_labels: true)
      assert GitHubConfig.status_labels?()

      Process.put(:issue, {"open", ["agent:todo", "status:open"]})
      assert :ok = Tracker.update_issue_state("7", "in-progress", [])
      assert_received {:"$gen_cast", {:request, "7"}}
      assert :ok = Tracker.update_issue_state("7", "human-review")
      assert_received {:"$gen_cast", {:request, "7"}}

      assert :ok = Tracker.add_label("7", "agent:parked")
      assert_received {:"$gen_cast", {:request, "7"}}
      assert :ok = Tracker.add_label("7", "complexity:2")
      refute_received {:"$gen_cast", _}

      refute_received {:add, _, "status:" <> _}
      refute_received {:remove, _, "status:" <> _}
      assert StatusLabelSync in child_modules()
    end

    defp child_modules do
      opts = [
        interactive_cli?: true,
        headless?: false,
        dashboard?: false,
        tailscale_funnel?: false,
        recording?: false,
        executor_mode?: false,
        ls_remote_ticker?: false,
        build_index?: false,
        repository_services?: true
      ]

      for spec <- AiurApplication.child_specs(opts), match?(%{id: _}, spec), do: spec.id
    end
  end

  describe "StatusLabelSync" do
    defp start_sync(snapshot, opts \\ []) do
      test = self()

      defaults = [
        name: nil,
        check_runtime?: false,
        subscribe: fn -> :ok end,
        snapshot: fn -> snapshot end,
        prefix: "agent",
        sync: fn id, prefix -> send(test, {:sync, id, prefix}) end,
        enabled?: fn -> true end,
        interval_ms: 50,
        request_interval_ms: 0
      ]

      start_supervised!({StatusLabelSync, Keyword.merge(defaults, opts)})
    end

    @tickets [
      %{identifier: "1", labels: ["agent:todo", "status:open"]},
      %{identifier: "2", labels: ["agent:in-progress", "status:open"]},
      %{identifier: "3", labels: []},
      %{identifier: "4", labels: ["nuc:todo"]}
    ]

    test "mismatched/2 picks only open tickets whose status label disagrees" do
      assert StatusLabelSync.mismatched(%Snapshot{status: :available, tickets: @tickets}, "agent") == ["2", "3"]
      assert StatusLabelSync.mismatched(%Snapshot{status: :stale, tickets: @tickets}, "agent") == []
    end

    test "backfills mismatched tickets one at a time and serves requests first" do
      pid = start_sync(%Snapshot{status: :available, tickets: @tickets}, interval_ms: 200)
      assert_receive {:sync, "2", "agent"}, 1_000
      StatusLabels.request_sync("9", pid)
      StatusLabels.request_sync("9", pid)
      assert_receive {:sync, "9", "agent"}, 1_000
      assert_receive {:sync, "3", "agent"}, 1_000
      refute_receive {:sync, _, _}, 300
    end

    test "a stale listing queues nothing; a later update re-reads the listing and replaces the backfill" do
      {:ok, listing} = Agent.start_link(fn -> %Snapshot{status: :stale, tickets: @tickets} end)
      pid = start_sync(nil, snapshot: fn -> Agent.get(listing, & &1) end)
      refute_receive {:sync, _, _}, 100

      Agent.update(listing, fn _ -> %Snapshot{status: :available, tickets: [%{identifier: "5", labels: ["agent:error"]}]} end)
      # OpenTicketSource broadcasts only the generation and status, never the tickets.
      send(pid, {:open_tickets_updated, %{generation: 2, status: :available}})
      assert_receive {:sync, "5", "agent"}, 1_000
      refute_receive {:sync, _, _}, 200
    end

    test "turning the flag off stops writes" do
      pid = start_sync(%Snapshot{status: :available, tickets: @tickets}, enabled?: fn -> false end)
      StatusLabels.request_sync("9", pid)
      refute_receive {:sync, _, _}, 300
    end

    test "a raising sync is logged and the queue keeps draining" do
      test = self()

      sync = fn
        "2", _prefix -> raise "boom"
        id, prefix -> send(test, {:sync, id, prefix})
      end

      ExUnit.CaptureLog.capture_log(fn ->
        start_sync(%Snapshot{status: :available, tickets: @tickets}, sync: sync)
        assert_receive {:sync, "3", "agent"}, 1_000
      end)
    end
  end
end
