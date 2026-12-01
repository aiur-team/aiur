defmodule Aiur.TicketDetail.StatusProjectionTest do
  use ExUnit.Case, async: true

  alias Aiur.TicketDetail.StatusProjection

  test "pending creator-visible command takes precedence over human review label" do
    raw = %{"state" => "open", "labels" => [%{"name" => "agent:human-review"}]}
    commands = [%{"state" => "pending"}]

    assert StatusProjection.status(raw, commands) == "waiting_on_creator"
  end

  test "dependency label maps to blocked" do
    assert StatusProjection.status(%{"state" => "open", "labels" => [%{"name" => "agent:blocked"}]}, []) == "blocked"
  end

  test "closed tickets stay done even when a creator command remains open" do
    assert StatusProjection.status(%{"state" => "closed"}, [%{"state" => "pending"}]) == "done"
  end
end
