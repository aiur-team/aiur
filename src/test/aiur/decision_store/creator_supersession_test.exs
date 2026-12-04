Code.require_file("../../support/decision_store_case.ex", __DIR__)

defmodule Aiur.DecisionStore.CreatorSupersessionTest do
  use Aiur.DecisionStoreCase, async: false

  test "a new creator Command moots older creator Commands outside its group", %{dir: dir} do
    store = start_store!(dir)
    answered = ask(store, "Pick the export format?", %{"audience" => "creator"})

    assert {:ok, %{decision: answered}} =
             answer(store, answered.decision_id, %{"expected_version" => 1, "idempotency_key" => "format", "custom_response" => "CSV"})

    deferred = ask(store, "What should the image caption say?", %{"audience" => "creator"})

    assert {:ok, %{decision: %{decision_status: :deferred}}} =
             DecisionStore.defer(deferred.decision_id, [actor: %{kind: :operator, id: "dashboard"}], store)

    older = ask(store, "Approve thumbnail revision?", %{"authority" => "human_required"})
    executor = ask(store, "Run the checks locally?", %{"audience" => "executor"})
    other = ask(store, "Change the background?", %{"audience" => "creator"}, ticket: %{@ticket | identifier: "980", url: "https://github.com/its-everdred/aiur/issues/980"})
    foreign = ask(store, "Change the heading?", %{"audience" => "creator"}, ticket: %{@ticket | url: "https://github.com/its-everdred/riffrec/issues/979"})
    native = ask(store, "Approve the pending tool call?", %{"kind" => "native_question", "audience" => "creator"})

    assert {:ok, %{decision: legacy}} =
             project_attention(store, Map.put(minimal_attention("Should we open the logs?"), "audience", "creator"))

    assert {:ok, %{decision_status: :open}} = DecisionStore.get(older.decision_id, store)

    grouped = ask(store, "Use a logo on the card?", %{"audience" => "creator", "tags" => ["group:card"]})
    assert_mooted_by(store, older, grouped)

    companion = ask(store, "Where should the logo go?", %{"authority" => "human_required", "tags" => ["group:card"]})
    assert {:ok, %{decision_status: :open}} = DecisionStore.get(grouped.decision_id, store)

    latest = ask(store, "Can we change the title?", %{"authority" => "human_required"})
    assert_mooted_by(store, grouped, latest)
    assert_mooted_by(store, companion, latest)
    assert {:ok, %{decision_status: :open}} = DecisionStore.get(latest.decision_id, store)

    for prior <- [executor, other, foreign, native, legacy] do
      assert {:ok, %{decision_status: :open, answer: nil}} = DecisionStore.get(prior.decision_id, store)
    end

    assert {:ok, %{decision_status: :decided, answer: %{custom_response: "CSV"}}} = DecisionStore.get(answered.decision_id, store)
    assert {:ok, %{decision_status: :deferred, answer: nil}} = DecisionStore.get(deferred.decision_id, store)
  end

  # Future regression guard for accidentally applying supersession to a duplicate.
  test "a duplicate creator re-ask leaves the existing Command open", %{dir: dir} do
    store = start_store!(dir)
    payload = %{"audience" => "creator", "blocking" => false, "question" => "Use the original image?", "source_id" => "image-1"}
    assert {:ok, %{status: :accepted, decision: first}} = request(store, payload)
    first_id = first.decision_id

    assert {:ok, %{status: :duplicate, decision: %{decision_id: ^first_id}}} =
             request(store, %{payload | "source_id" => "image-2"})

    assert {:ok, %{decision_status: :open}} = DecisionStore.get(first_id, store)
    assert {:ok, [%{type: :requested}]} = DecisionStore.audit_history(first_id, store)
  end

  test "an answer to a superseded creator Command is accepted as its original verdict", %{dir: dir} do
    parent = self()

    dispatcher = fn decision, _opts ->
      answer = Decision.active_answer(decision)
      send(parent, {:creator_verdict_dispatched, decision.decision_id, answer.custom_response, decision.decision_status})
      {:ok, %{status: :accepted, item: %{id: 812}}}
    end

    store = start_store!(dir, dispatcher: dispatcher, dispatch_delay_ms: 0)
    prior = ask(store, "Which title should we use?", %{"audience" => "creator"})
    replacement = ask(store, "Which subtitle should we use?", %{"audience" => "creator"})

    assert {:ok, %{status: :accepted, decision: %{decision_status: :decided, answer: %{custom_response: "Original title"}}}} =
             answer(store, prior.decision_id, %{
               "expected_version" => prior.version,
               "idempotency_key" => "late-title-verdict",
               "custom_response" => "Original title"
             })

    assert {:ok, %{decision_status: :decided, answer: %{custom_response: "Original title"}}} =
             DecisionStore.get(prior.decision_id, store)

    assert {:ok, %{decision_status: :open, answer: nil}} = DecisionStore.get(replacement.decision_id, store)
    assert_receive {:creator_verdict_dispatched, id, "Original title", :decided}, 2_000
    assert id == prior.decision_id

    unrelated = ask(store, "Use a blue background?", %{"audience" => "creator"})

    assert {:ok, %{status: :accepted}} =
             DecisionStore.moot(unrelated.decision_id, %{"reason_class" => "ticket_closed"}, [actor: %{kind: :operator, id: "dashboard"}], store)

    assert {:error, {:conflict, :moot}} =
             answer(store, unrelated.decision_id, %{
               "expected_version" => unrelated.version,
               "idempotency_key" => "answer-unrelated-moot",
               "custom_response" => "Use orange"
             })
  end

  # Future regression guard for treating a partial write as an ungrouped request.
  test "failed attribution does not supersede a grouped Command", %{dir: dir} do
    reservations = :atomics.new(1, [])

    store =
      start_store!(dir,
        event_id_reserver: fn ->
          if :atomics.add_get(reservations, 1, 1) == 2, do: {:error, :not_durable}, else: Aiur.Events.reserve_durable_id()
        end
      )

    fields = %{"audience" => "creator", "tags" => ["group:art"]}
    first = ask(store, "Use an illustrated border?", fields)
    assert first.tags == ["group:art"]

    capture_log(fn ->
      replacement = ask(store, "Can we reduce the shadows?", fields)
      assert replacement.tags == []
    end)

    assert {:ok, %{decision_status: :open}} = DecisionStore.get(first.decision_id, store)
  end

  defp ask(store, question, fields, opts \\ []) do
    payload = Map.merge(%{"blocking" => false, "question" => question}, fields)
    assert {:ok, %{status: :accepted, decision: decision}} = request(store, payload, opts)
    decision
  end

  defp assert_mooted_by(store, prior, replacement) do
    assert {:ok, %{decision_status: :moot, answer: nil}} = DecisionStore.get(prior.decision_id, store)
    assert {:ok, events} = DecisionStore.audit_history(prior.decision_id, store)
    assert %{type: :decision_mooted, data: %{reason_class: "superseded", detail: detail, actor: %{kind: :system, id: actor_id}}} = List.last(events)
    assert detail == "Replaced by #{replacement.decision_id}."
    assert actor_id == "superseded-by:#{replacement.decision_id}"
  end
end
