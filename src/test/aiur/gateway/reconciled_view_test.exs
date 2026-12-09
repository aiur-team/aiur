defmodule Aiur.Gateway.ReconciledViewTest do
  use ExUnit.Case, async: true

  alias Aiur.Gateway.ReconciledView

  test "deduplicates per repository and uses the highest ownership epoch even if its gateway is offline" do
    local = gateway("local", "a", "online", 300, [project("Org/Repo", [ticket("12", "a", 1)]), project("Org/Other", [ticket("12", nil, nil)])])

    peer = gateway("nook", "b", "unreachable", 60, [project("org/repo", [ticket("12", "b", 2)])])

    assert %{gateways: [_, %{name: "nook", connectivity: "unreachable", age_ms: 240}], projects: [other, repo]} = ReconciledView.build([local, peer], 300)
    assert %{repo: "org/other", tickets: [%{"identifier" => "12", "owner_gateway" => nil}]} = other
    assert %{repo: "org/repo", tickets: [%{"identifier" => "12", "owner_gateway" => "nook", "owner_gateway_id" => "b", "gateway" => "nook"}]} = repo
  end

  test "a newer release invalidates a last-known owner claim" do
    released = gateway("local", "a", "online", 300, [project("org/repo", [ticket("12", nil, 3)])])
    previous = gateway("nook", "b", "unreachable", 60, [project("org/repo", [ticket("12", "b", 2)])])

    assert %{projects: [%{tickets: [%{"owner_gateway_id" => nil, "gateway" => "local"}]}]} = ReconciledView.build([released, previous], 300)
  end

  test "routes Commands from a hosted gateway to their repository or the gateway itself" do
    gateway = gateway("hosted", "a", "online", 100, [project("org/a", []), project("org/b", [])])
    unscoped = %{"decision_id" => "c1", "repo" => nil}
    scoped = %{"decision_id" => "c2", "repo" => "org/b"}
    gateway = put_in(gateway, [:snapshot, "commands"], %{"entries" => [unscoped, scoped], "more" => true})

    assert %{gateways: [%{commands: %{"entries" => [^unscoped], "more" => true}}], projects: [a, b]} = ReconciledView.build([gateway], 100)
    assert %{repo: "org/a", sources: [%{"commands" => %{"entries" => []}}]} = a
    assert %{repo: "org/b", sources: [%{"commands" => %{"entries" => [^scoped]}}]} = b
  end

  defp gateway(name, id, connectivity, at, projects) do
    %{name: name, id: id, label: name, connectivity: connectivity, observed_at: at, snapshot: %{"projects" => projects}}
  end

  defp project(repo, tickets), do: %{"repo" => repo, "tickets" => tickets, "freshness" => "current"}

  defp ticket(id, owner, epoch), do: %{"identifier" => id, "activity" => "running", "ownership" => %{"gateway_id" => owner, "epoch" => epoch}}
end
