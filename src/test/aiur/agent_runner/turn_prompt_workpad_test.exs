defmodule Aiur.AgentRunner.TurnPromptWorkpadTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentRunner.TurnPrompt
  alias Aiur.Issue

  test "fresh continuation includes the daemon-read existing Workpad" do
    identity = %Aiur.TrackerIdentity{status: :joinable, kind: :github, owner: "test-org", repository: "test-repo", identifier: "1091"}
    issue = %Issue{id: "1091", identifier: "1091", tracker_identity: identity, title: "Fetch graph", state: "rework"}
    prompt = TurnPrompt.build_turn_prompt(issue, [workpad_reader: fn ^identity -> "## Agent Workpad\n\nResume this work." end], 1, nil)

    assert prompt =~ "Existing Agent Workpad"
    assert prompt =~ "Resume this work."
    assert prompt =~ "aiur_publish"
  end
end
