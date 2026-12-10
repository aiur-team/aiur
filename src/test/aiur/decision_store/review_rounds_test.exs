Code.require_file("../../support/decision_store_case.ex", __DIR__)

defmodule Aiur.DecisionStore.ReviewRoundsTest do
  use Aiur.DecisionStoreCase, async: false

  test "raising a second card for the same round updates and returns the existing card", %{dir: dir} do
    store = start_store!(dir)
    fields = %{"options" => [option("approve", "Approve")], "context" => %{"long_context_markdown" => "CI is green."}}
    assert {:ok, %{status: :accepted, decision: first}} = raise_card(store, 1, "Review the PR?", fields)

    second = %{
      "blocking" => true,
      "options" => [option("approve", "Approve"), option("changes", "Request changes")],
      "context" => %{"long_context_markdown" => "Screenshots attached."}
    }

    assert {:ok, %{status: :accepted, decision: updated}} = raise_card(store, 1, "Does the mobile layout pass?", second)

    assert updated.decision_id == first.decision_id
    assert updated.version == 2
    assert updated.question == "Review the PR?"
    assert updated.blocking
    assert updated.tags == ["review-round:1"]
    assert Enum.map(updated.options, & &1.id) == ["approve", "changes"]
    assert updated.context.long_context_markdown == "CI is green.\n\nDoes the mobile layout pass?\n\nScreenshots attached."
    assert open_ids(store) == [first.decision_id]

    assert {:ok, %{status: :duplicate, decision: %{version: 2}}} = raise_card(store, 1, "Does the mobile layout pass?", second)
  end

  test "an answered round returns its card instead of asking again", %{dir: dir} do
    store = start_store!(dir)
    assert {:ok, %{decision: card}} = raise_card(store, 1, "Review the PR?")
    verdict = %{"expected_version" => 1, "idempotency_key" => "r1", "custom_response" => "Ship it"}
    assert {:ok, _} = answer(store, card.decision_id, verdict)

    assert {:ok, %{status: :duplicate, decision: %{decision_id: id, answer: %{custom_response: "Ship it"}}}} =
             raise_card(store, 1, "Review the PR again?")

    assert id == card.decision_id
    assert open_ids(store) == []
  end

  test "a new round supersedes the previous round's open card", %{dir: dir} do
    store = start_store!(dir)
    assert {:ok, %{decision: first}} = raise_card(store, 1, "Review the PR?")
    assert {:ok, _} = DecisionStore.defer(first.decision_id, [actor: %{kind: :operator, id: "dashboard"}], store)

    # The same wording must not collapse into the previous round.
    assert {:ok, %{status: :accepted, decision: second}} = raise_card(store, 2, "Review the PR?")

    assert second.decision_id != first.decision_id
    assert open_ids(store) == [second.decision_id]
    assert {:ok, %{decision_status: :moot}} = DecisionStore.get(first.decision_id, store)
    assert {:error, {:conflict, {:stale_review_round, 1, 2}}} = raise_card(store, 1, "Late round one?")
  end

  test "rounds are scoped to their ticket", %{dir: dir} do
    store = start_store!(dir)
    other = %{@ticket | identifier: "980", url: "https://github.com/its-everdred/aiur/issues/980"}
    assert {:ok, %{decision: first}} = raise_card(store, 1, "Review the PR?")
    assert {:ok, %{status: :accepted, decision: second}} = raise_card(store, 2, "Review the PR?", %{}, ticket: other)
    assert Enum.sort(open_ids(store)) == Enum.sort([first.decision_id, second.decision_id])
  end

  test "a malformed review round tag is refused", %{dir: dir} do
    store = start_store!(dir)

    for {tags, reason} <- [{["review-round:two"], :invalid_review_round}, {["review-round:1", "review-round:2"], :multiple_review_rounds}] do
      assert {:error, {:decision_invalid, {:tags, ^reason}}} =
               request(store, %{"question" => "Review?", "blocking" => false, "tags" => tags})
    end
  end

  defp raise_card(store, round, question, fields \\ %{}, opts \\ []) do
    payload = Map.merge(%{"question" => question, "blocking" => false, "tags" => ["review-round:#{round}"]}, fields)
    request(store, payload, opts)
  end

  defp option(id, label), do: %{"id" => id, "label" => label}

  defp open_ids(store) do
    for {id, %{decision_status: status}} <- :sys.get_state(store).current, status in [:open, :deferred], do: id
  end
end
