defmodule Aiur.LandingWatch.ConflictCensusTest do
  use Aiur.TestSupport
  import ExUnit.CaptureIO

  test "status counts observed conflicts and keeps unknown mergeability separate" do
    observations = [
      %{number: 1, state: "OPEN", mergeable: "CONFLICTING"},
      %{number: 2, state: "OPEN", mergeable: "MERGEABLE"},
      %{number: 3, state: "OPEN", mergeable: "UNKNOWN"},
      %{number: 4, state: "CLOSED", mergeable: "CONFLICTING"}
    ]

    assert :ok =
             Aiur.LandingWatch.poll(
               observe_fun: fn _ -> {:ok, observations} end,
               journal_prune_fun: fn _, _ -> :ok end,
               runner_queue_fun: fn _, _ -> :ok end,
               queue_reconcile_fun: fn _, _ -> :ok end,
               process_fun: fn _, _ -> :ok end,
               conflict_census_to: self()
             )

    assert_received {:conflict_census, %{conflicting: 1, open: 3, unknown: 1, observed_at_ms: at} = census}
    line = Aiur.MergePolicyCLI.conflict_line(%{conflict_census: census}, at + 5_000)
    assert line =~ "conflicting=1 open=3 unknown=1 observed=5s ago"
    assert Aiur.MergePolicyCLI.conflict_line(%{}, at) == "PR CONFLICTS unavailable"

    # Future regression guard: absent observation details never become defaults.
    unknown = Aiur.MergePolicyCLI.conflict_line(%{conflict_census: %{census | repo: nil, observed_at_ms: nil}}, at)
    assert unknown =~ "repo=unknown"
    assert unknown =~ "observed=unknown ago"

    parent = self()
    handler = {__MODULE__, make_ref()}
    :ok = :telemetry.attach(handler, [:aiur, :landing_watch, :poll, :stop], fn _, _, _, _ -> send(parent, {:landing_poll_done, self()}) end, nil)
    on_exit(fn -> :telemetry.detach(handler) end)
    dir = Aiur.TestSupport.tmp_root!("conflict-census")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)

    watcher =
      start_supervised!(
        {Aiur.LandingWatch,
         name: nil,
         subscribe: false,
         send_after_fun: fn _, _, _ -> :ok end,
         observe_fun: fn _ -> {:ok, observations} end,
         journal_path: Path.join(dir, "journal.json"),
         journal_prune_fun: fn _, _ -> :ok end,
         runner_queue_fun: fn _, _ -> :ok end,
         queue_reconcile_fun: fn _, _ -> :ok end,
         process_fun: fn _, _ -> :ok end}
      )

    receive_barrier({:landing_poll_done, ^watcher})
    output = capture_io(fn -> Aiur.MergePolicyCLI.print(watcher) end)
    assert output =~ "conflicting=1 open=3 unknown=1 observed="
  end
end
