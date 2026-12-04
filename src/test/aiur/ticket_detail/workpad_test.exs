defmodule Aiur.TicketDetail.WorkpadTest do
  use ExUnit.Case, async: true

  alias Aiur.TicketDetail.Workpad

  test "accepts daemon-authored workpads when App and worker identities differ" do
    comment = %{"user" => %{"login" => "daemon-app[bot]"}, "body" => "## Agent Workpad\n\nresume"}

    assert Workpad.trusted_workpad_author?(comment, ["worker-login", "daemon-app[bot]"])
  end

  test "does not accept unrelated authors or comments" do
    assert Workpad.trusted_workpad_author?(%{"user" => %{"login" => "WORKER"}, "body" => "## Agent Workpad"}, ["worker"])
    refute Workpad.trusted_workpad_author?(%{"user" => %{"login" => "human"}, "body" => "## Agent Workpad"}, ["worker", "daemon"])
    refute Workpad.trusted_workpad_author?(%{"user" => %{"login" => "daemon"}, "body" => "ordinary comment"}, ["daemon"])
  end
end
