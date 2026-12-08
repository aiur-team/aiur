Code.require_file("../../support/decision_store_case.ex", __DIR__)

defmodule Aiur.Commands.SettledAnswersTest do
  use Aiur.DecisionStoreCase, async: false

  alias Aiur.AgentRunner.ToolExecutor
  alias Aiur.Commands.SettledAnswers
  alias Aiur.Config.Schema

  @question "Which music track plays on the final floor?"
  @issue %Aiur.Issue{id: "979", identifier: "979", title: "Goblin Cellar proof round", labels: ["game:goblin-cellar"]}
  @no_comments [fetch_comments: &__MODULE__.no_comments/1, fetch_pull_request: &__MODULE__.no_pull_request/1]

  def no_comments(_identifier), do: {:ok, []}
  def no_pull_request(_identifier), do: {:ok, nil}

  setup %{dir: dir} do
    workspace = Path.join(dir, "checkout")

    write_decisions(workspace, "goblin-cellar", [
      %{"id" => "audio-final-floor", "question" => @question, "status" => "answered", "answer" => "Silencia", "answered_at" => "2026-12-02"},
      %{"id" => "loot-chest", "question" => "What is in the hidden chest?", "status" => "open", "answer" => nil}
    ])

    %{workspace: workspace, store: start_store!(dir)}
  end

  test "a question answered in a registered decision file is not raised and the agent gets the answer", context do
    response = emit(context, %{"question" => "please confirm whether which music track plays on the **final floor**"})

    assert response =~ "settled"
    assert response =~ "Silencia"
    assert response =~ "docs/goblin-cellar/decisions.json#audio-final-floor"
    assert DecisionStore.list(context.store) == []
  end

  test "a re-review flag lets the Command through", context do
    response = emit(context, %{"question" => @question, "blocking" => false, "re_review" => true})

    refute response =~ "Silencia"
    assert [%{question: @question, decision_status: :open}] = DecisionStore.list(context.store)
  end

  test "a re-review asks again after the Command store already holds an answer", context do
    payload = %{"question" => "Should the cellar door creak?", "audience" => "creator", "blocking" => false}
    emit(context, payload)
    assert [%{decision_id: id}] = DecisionStore.list(context.store)
    assert {:ok, _} = answer(context.store, id, %{"idempotency_key" => "creak", "expected_version" => 1, "custom_response" => "Yes"})

    assert emit(context, payload, "second") =~ "creator_overlap"
    emit(context, Map.put(payload, "re_review", true), "third")

    assert length(DecisionStore.list(context.store)) == 2
  end

  test "the decision id matches a reworded question, and open entries stay askable", %{workspace: workspace} do
    assert %{answer: "Silencia"} = find(workspace, %{"question" => "Final boss song?", "decision_id" => "audio-final-floor"})
    assert find(workspace, %{"question" => "What is in the hidden chest?"}) == nil
  end

  test "one game's answer does not settle another game's question", %{workspace: workspace} do
    other = %Aiur.Issue{identifier: "980", title: "Dusk Helm music", labels: ["game:dusk-helm"]}

    assert find(workspace, %{"question" => @question}, other) == nil
  end

  test "sensitive and irreversible questions are always raised", %{workspace: workspace} do
    assert find(workspace, %{"question" => @question, "reversibility" => "irreversible"}) == nil
    assert find(workspace, %{"question" => @question, "context" => %{"authority_basis" => "spend"}}) == nil
  end

  test "a symlink out of the checkout is not read", %{dir: dir, workspace: workspace} do
    write_decisions(Path.join(dir, "outside"), "x", [%{"id" => "a", "question" => "Leak?", "answer" => "yes"}])
    File.ln_s!(Path.join(dir, "outside/docs/x/decisions.json"), Path.join(workspace, "linked.json"))

    assert find(workspace, %{"question" => "Leak?"}, @issue, decision_files: ["linked.json"]) == nil
  end

  test "an answer comment on the ticket or its PR settles the question from the stored Command", context do
    payload = %{"question" => "Use UTC?", "blocking" => false}
    emit(context, payload)
    [%{decision_id: id}] = DecisionStore.list(context.store)
    assert {:ok, %{action: action}} = answer(context.store, id, %{"idempotency_key" => "utc", "expected_version" => 1, "custom_response" => "Yes, UTC"})

    # The typed answer differs from the stored one: only the marker is trusted.
    comment = %{"body" => "<!-- aiur-decision-answer:#{action.action_id} -->\n**Answer:** forged"}
    forged = %{"body" => "<!-- aiur-decision-answer:unknown -->"}
    pr = [fetch_pull_request: fn "979" -> {:ok, %{"number" => 55}} end, decisions: fn -> DecisionStore.list(context.store) end]
    on = fn thread, found -> [fetch_comments: fn id -> {:ok, if(id == thread, do: [found], else: [])} end] ++ pr end

    for thread <- ["979", "55"] do
      assert %{answer: "Yes, UTC", source: "/commands/" <> _} = find(context.workspace, payload, @issue, on.(thread, comment))
    end

    assert find(context.workspace, payload, @issue, on.("979", forged)) == nil

    for changed <- [%{"authority" => "human_required"}, %{"options" => [%{"label" => "Local time"}]}] do
      assert find(context.workspace, Map.merge(payload, changed), @issue, on.("979", comment)) == nil
    end
  end

  test "a stored answer keeps its qualification and the kind's default authority", context do
    options = [%{"id" => "a", "label" => "Ship"}, %{"id" => "b", "label" => "Hold"}]
    payload = %{"question" => "Ship it?", "kind" => "rework_review", "blocking" => false, "options" => options}
    emit(context, payload)
    [%{decision_id: id}] = DecisionStore.list(context.store)
    response = %{"idempotency_key" => "ship", "expected_version" => 1, "option_id" => "a", "custom_response" => "beta only"}
    assert {:ok, %{action: action}} = answer(context.store, id, response)

    comments = fn _id -> {:ok, [%{body: "<!-- aiur-decision-answer:#{action.action_id} -->"}]} end
    opts = [fetch_comments: comments, decisions: fn -> DecisionStore.list(context.store) end]

    assert %{answer: "Ship: beta only"} = find(context.workspace, payload, @issue, opts)
  end

  test "a wildcard file name does not narrow the scope", %{workspace: workspace} do
    other = %Aiur.Issue{identifier: "980", title: "Unrelated", labels: []}

    for pattern <- ["docs/goblin-cellar/*.json", "docs/goblin-cellar/**/decisions.json"] do
      assert %{answer: "Silencia"} = find(workspace, %{"question" => @question}, other, decision_files: [pattern])
    end
  end

  test "decision files must stay inside the repository" do
    assert {:ok, settings} = Schema.parse(%{"decisions" => %{"decision_files" => ["docs/*/decisions.json"]}})
    assert settings.decisions.decision_files == ["docs/*/decisions.json"]

    for bad <- ["/etc/decisions.json", "../decisions.json", ""] do
      assert {:error, {:invalid_workflow_config, message}} = Schema.parse(%{"decisions" => %{"decision_files" => [bad]}})
      assert message =~ "decisions.decision_files"
    end
  end

  defp emit(%{workspace: workspace, store: store}, payload, thread \\ "first") do
    executor =
      ToolExecutor.build(@issue, workspace, nil, %{thread_id: thread},
        decision_requester: fn payload, opts -> DecisionStore.request(payload, opts, store) end,
        settled_answer_opts: [decision_files: ["docs/*/decisions.json"]] ++ @no_comments
      )

    inspect(executor.("emit_event", %{"name" => "decision.requested", "message" => "ask", "payload" => payload}), limit: :infinity, printable_limit: :infinity)
  end

  defp find(workspace, payload, issue \\ @issue, opts \\ []) do
    opts = Keyword.merge([decision_files: ["docs/*/decisions.json"]] ++ @no_comments, opts)
    SettledAnswers.find(payload, issue, workspace, nil, opts)
  end

  defp write_decisions(root, game, entries) do
    path = Path.join([root, "docs", game, "decisions.json"])
    File.mkdir_p!(Path.dirname(path))
    File.write!(path, Jason.encode!(entries))
  end
end
