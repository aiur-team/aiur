defmodule Aiur.Gateway.SnapshotCLITest do
  use ExUnit.Case, async: true

  import ExUnit.CaptureIO

  alias Aiur.Gateway.{ReconciledView, SnapshotCLI}

  test "text output shows each source's freshness and age and marks rows from a gateway that is not current" do
    now = 1_800_000_000_000
    at = fn ms_ago -> now |> Kernel.-(ms_ago) |> DateTime.from_unix!(:millisecond) |> DateTime.to_iso8601() end

    local = gateway("local", "a", "online", now, [project("org/repo", at.(5_000), "current", [ticket("1", "a", 1, "running")])])
    owner = gateway("nuc", "b", "unreachable", now - 240_000, [project("org/repo", at.(240_000), "current", [ticket("2", "b", 2, "running")])])
    stale = gateway("pc", "c", "online", now, [project("org/other", at.(1_000), "stale", [ticket("3", "c", 1, "running")])])

    output = capture_io(fn -> SnapshotCLI.render(ReconciledView.build([local, owner, stale], now), :status) end)

    assert output =~ "  Source local current · 5 sec ago"
    assert output =~ "  Source nuc current · 4 min ago"
    assert output =~ "  Source pc stale · 1 sec ago"
    assert output =~ ~r/#1 .*Seen on local\n/
    assert output =~ ~r/#2 .*Seen on nuc · STALE \(unreachable\)\n/
    assert output =~ ~r/#3 .*Seen on pc · STALE \(stale\)\n/
  end

  defp gateway(name, id, connectivity, at, projects) do
    %{name: name, id: id, label: name, connectivity: connectivity, observed_at: at, snapshot: %{"projects" => projects}}
  end

  defp project(repo, observed_at, freshness, tickets), do: %{"repo" => repo, "tickets" => tickets, "freshness" => freshness, "observed_at" => observed_at}

  defp ticket(id, owner, epoch, activity) do
    %{"identifier" => id, "state" => "in-progress", "title" => "T#{id}", "activity" => activity, "ownership" => %{"gateway_id" => owner, "epoch" => epoch}}
  end
end
