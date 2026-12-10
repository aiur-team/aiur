defmodule Aiur.Orchestrator.Dispatcher.ApprovedWorkTest do
  use Aiur.TestSupport

  alias Aiur.AgentRunner.TurnProgress
  alias Aiur.Config.Schema
  alias Aiur.Orchestrator.Dispatcher.ApprovedWork

  @head String.duplicate("a", 40)
  @newer String.duplicate("b", 40)

  defp issue do
    %Issue{id: "42", identifier: "42", title: "Build", state: "In Progress", description: "Related: #7", labels: []}
  end

  defp pull(number, ticket) do
    %{"number" => number, "body" => "Closes ##{ticket}", "head" => %{"ref" => "topic", "repo" => %{"full_name" => "o/r"}}}
  end

  defp sources(overrides \\ []) do
    Keyword.merge(
      [
        settings: %{enabled: true, trial_tickets: []},
        pulls: fn -> {:ok, "o/r", [pull(100, 7), pull(101, 999)]} end,
        approval: fn 100 -> {:ok, {@head, @head}} end,
        issues: fn ["7"] -> {:ok, []} end,
        decisions: fn -> [] end
      ],
      overrides
    )
  end

  defp render(overrides), do: ApprovedWork.render(issue(), approved_work_sources: sources(overrides))

  test "the first and continuation worker prompts include a related approved head" do
    for turn <- [1, 2] do
      prompt = AgentRunner.build_turn_prompt_for_test(issue(), [approved_work_prompt: {ApprovedWork, []}, approved_work_sources: sources()], turn, 5)

      assert prompt =~ "approved head `#{@head}`"
      assert prompt =~ "Build on it"
      assert prompt =~ "explicit reason in the `## Agent Workpad`"
      refute prompt =~ "PR #101"
    end
  end

  test "only trial tickets get the section while disabled" do
    assert render(settings: %{enabled: false, trial_tickets: []}) == ""
    assert render(settings: %{enabled: false, trial_tickets: ["42"]}) =~ @head
  end

  test "marks commits pushed after the approval as unapproved" do
    prompt = render(approval: fn _ -> {:ok, {@newer, @head}} end)

    assert prompt =~ "approved head `#{@head}`"
    assert prompt =~ "moved to `#{@newer}`"
  end

  test "omits unapproved pull requests and reports unreadable sources" do
    assert render(approval: fn _ -> {:ok, {@head, nil}} end) == ""
    assert render(approval: fn _ -> {:error, :timeout} end) =~ "could not be read"
    assert render(pulls: fn -> exit(:down) end) =~ "could not be loaded"
  end

  test "lists designs only from design-approved tickets" do
    related = %{identifier: "7", description: "Design: docs/design/x/mock.html", labels: ["design:approved"]}

    assert render(issues: fn _ -> {:ok, [related]} end) =~ "Ticket #7: `docs/design/x/mock.html`"
    refute render(issues: fn _ -> {:ok, [%{related | labels: []}]} end) =~ "mock.html"
  end

  test "lists answered Commands of related tickets and the trial key parses" do
    answer = struct(Aiur.DecisionAnswer, action_id: "a1", selected_option_id: "keep", accepted_at: DateTime.utc_now())

    decision =
      struct(Aiur.Decision,
        question: "Keep the layout?",
        options: [%{id: "keep", label: "Keep it"}],
        ticket: %{identifier: "7"},
        decision_status: :resolved,
        active_action_id: "a1",
        answer: answer
      )

    assert render(decisions: fn -> [decision] end) =~ "Ticket #7: Keep the layout? Answer: Keep it"
    refute render(decisions: fn -> [%{decision | decision_status: :open}] end) =~ "Keep the layout?"
    assert {:ok, %{approved_work: %{enabled: false, trial_tickets: ["42"]}}} = Schema.parse(%{"approved_work" => %{"trial_tickets" => ["42"]}})
  end

  test "keeps dispatch-time blockers on later turns and ignores them in the no-op digest" do
    opts = [approved_work_prompt: {ApprovedWork, [%{identifier: "7"}]}, approved_work_sources: sources()]
    prompt = AgentRunner.build_turn_prompt_for_test(%{issue() | description: ""}, opts, 2, 5)
    moved = String.replace(prompt, @head, @newer)

    assert prompt =~ "approved head `#{@head}`"
    assert TurnProgress.prompt_digest(prompt) == TurnProgress.prompt_digest(moved)
  end
end
