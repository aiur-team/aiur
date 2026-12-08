defmodule Aiur.TicketConsolidationTest do
  use ExUnit.Case, async: false

  alias Aiur.{Issue, OverlapReviewer, TicketConsolidation}
  alias Aiur.OverlapReviewer.Report

  defmodule FakeTracker do
    def issue_closure(id, _age), do: {:ok, %{open?: get(id).open?, state_reason: get(id)[:state_reason]}}
    def fetch_issue_states_by_ids([id]), do: {:ok, [get(id).issue]}
    def fetch_classified_issue_comments(id), do: {:ok, get(id).comments}
    def blocked_by(id), do: {:ok, get(id).blocked_by}
    def create_comment(id, body), do: put(id, :comments, get(id).comments ++ [%{"body" => body, "author_association" => "OWNER"}])
    def update_issue_state(id, state, _opts), do: put(id, :issue, %{get(id).issue | state: state})

    def get(id), do: Process.get({:ticket, id})

    def put(id, key, value) do
      Process.put({:ticket, id}, Map.put(get(id), key, value))
      :ok
    end
  end

  defp seed(id, attrs) do
    issue = %Issue{id: id, identifier: id, title: "Ticket #{id}", description: attrs[:body] || "Body #{id}", state: "todo"}
    Process.put({:ticket, id}, %{open?: true, issue: issue, comments: attrs[:comments] || [], blocked_by: attrs[:blocked_by] || []})
  end

  defp opts(extra) do
    decision = %{decision_id: "dec_1", question: "Which store?", answer: %{}, decision_status: :resolved}

    Keyword.merge(
      [
        id: 10,
        other: 11,
        reason: "same change",
        tracker: FakeTracker,
        pulls_fun: fn id -> {:ok, if(id == "11", do: [%{number: 90, state: :closed}], else: [])} end,
        decisions_fun: fn "11" -> {:ok, [decision]} end,
        blocking_fun: fn "11" -> {:ok, ["12"]} end,
        declare_fun: fn dependent, blocker ->
          FakeTracker.put(dependent, :blocked_by, FakeTracker.get(dependent).blocked_by ++ [blocker])
          {:ok, %{}}
        end,
        unblock_fun: fn dependent, blocker ->
          FakeTracker.put(dependent, :blocked_by, FakeTracker.get(dependent).blocked_by -- [blocker])
          {:ok, :removed}
        end,
        close_fun: fn id -> FakeTracker.put(id, :open?, false) end
      ],
      extra
    )
  end

  setup do
    seed("10", [])
    comment = %{"html_url" => "https://github.test/c/1", "user" => %{"login" => "kim"}, "body" => "note"}
    seed("11", body: "Must export CSV, ask @kim <!-- hidden -->", comments: [comment], blocked_by: ["7"])
    seed("12", blocked_by: ["11"])
    :ok
  end

  test "leaves one open ticket carrying the duplicate's context and edges" do
    assert {:ok, %{survivor: "10", duplicate: "11"}} = TicketConsolidation.consolidate(opts([]))

    assert FakeTracker.get("10").open?
    refute FakeTracker.get("11").open?
    assert FakeTracker.get("11").issue.state == "cancelled"

    assert [%{"body" => summary}] = FakeTracker.get("10").comments
    assert summary =~ "> Must export CSV"
    refute summary =~ "@kim"
    refute summary =~ "<!-- hidden"
    assert summary =~ "https://github.test/c/1 by `kim`"
    assert summary =~ "Which store? (answered; `aiur command dec_1`)"
    assert summary =~ "#90 (closed)"

    assert FakeTracker.get("10").blocked_by == ["7"]
    assert FakeTracker.get("12").blocked_by == ["10"]
    assert List.last(FakeTracker.get("11").comments)["body"] =~ "duplicate of #10"
  end

  test "a failed edge write leaves the duplicate open and a rerun posts one summary" do
    failing = opts(declare_fun: fn _, _ -> {:error, :cycle_detected} end)
    assert {:error, {:dependencies, :cycle_detected}} = TicketConsolidation.consolidate(failing)
    assert FakeTracker.get("11").open?

    assert {:ok, _} = TicketConsolidation.consolidate(opts([]))
    assert length(FakeTracker.get("10").comments) == 1
  end

  test "keeps the ticket with an open PR unless --into says otherwise" do
    pulls = fn id -> {:ok, if(id == "11", do: [%{number: 91, state: :open}], else: [])} end
    stop = fn id -> {:error, {:picked, id}} end

    assert {:error, {:decisions, {:picked, "10"}}} = TicketConsolidation.consolidate(opts(pulls_fun: pulls, decisions_fun: stop))
    assert {:error, {:decisions, {:picked, "11"}}} = TicketConsolidation.consolidate(opts(pulls_fun: pulls, into: 10, decisions_fun: stop))
  end

  test "a rerun keeps the survivor that already holds the summary" do
    failing = opts(into: 11, blocking_fun: fn "10" -> {:ok, ["12"]} end, decisions_fun: fn "10" -> {:ok, []} end, declare_fun: fn _, _ -> {:error, :boom} end)
    FakeTracker.put("10", :blocked_by, ["7"])
    assert {:error, {:dependencies, :boom}} = TicketConsolidation.consolidate(failing)

    rerun = opts(blocking_fun: fn "10" -> {:ok, []} end, decisions_fun: fn "10" -> {:ok, []} end)
    assert {:ok, %{survivor: "11", duplicate: "10"}} = TicketConsolidation.consolidate(rerun)
  end

  test "drops the duplicate's edge to the survivor before declaring others" do
    FakeTracker.put("11", :blocked_by, ["10"])
    test = self()

    log = fn kind ->
      fn dependent, blocker ->
        send(test, {:edge, kind, dependent, blocker})
        {:ok, kind}
      end
    end

    assert {:ok, _} = TicketConsolidation.consolidate(opts(declare_fun: log.(:declare), unblock_fun: log.(:unblock)))
    assert_received {:edge, first_kind, first_dependent, first_blocker}
    assert {first_kind, first_dependent, first_blocker} == {:unblock, "11", "10"}
  end

  test "a rerun after a failed close repeats neither comment" do
    failing = opts(close_fun: fn _ -> {:error, :boom} end)
    assert {:error, {:close, :boom}} = TicketConsolidation.consolidate(failing)
    assert {:ok, _} = TicketConsolidation.consolidate(opts([]))

    assert length(FakeTracker.get("10").comments) == 1
    assert length(FakeTracker.get("11").comments) == 2
  end

  test "refuses a ticket already closed as duplicate of something else" do
    FakeTracker.put("11", :open?, false)
    FakeTracker.put("11", :state_reason, "duplicate")

    assert {:error, {:closed, "11"}} = TicketConsolidation.consolidate(opts([]))
    assert FakeTracker.get("10").comments == []
  end

  test "copied requirements keep carriage returns inside the quote and no cut secret" do
    secret = "ghp_" <> String.duplicate("a1B2", 9)
    FakeTracker.put("11", :issue, %{FakeTracker.get("11").issue | description: "one\rtwo " <> String.duplicate("x", 5_980) <> " " <> secret})

    assert {:ok, _} = TicketConsolidation.consolidate(opts([]))
    assert [%{"body" => summary}] = FakeTracker.get("10").comments
    assert summary =~ "> one\n> two"
    refute summary =~ "ghp_"
  end

  test "refuses a closed ticket before writing" do
    FakeTracker.put("11", :open?, false)

    assert {:error, {:closed, "11"}} = TicketConsolidation.consolidate(opts([]))
    assert FakeTracker.get("10").comments == []
  end

  test "an extend verdict comments and closes nothing" do
    test = self()
    previous = Application.fetch_env(:aiur, :memory_tracker_recipient)
    Application.put_env(:aiur, :memory_tracker_recipient, test)

    on_exit(fn ->
      case previous do
        {:ok, value} -> Application.put_env(:aiur, :memory_tracker_recipient, value)
        :error -> Application.delete_env(:aiur, :memory_tracker_recipient)
      end
    end)

    state = %{reports: %{}, pending_comments: %{}, wake: fn _ -> :ok end, comment: fn ticket, body -> send(test, {:comment, ticket, body}) && :ok end}
    review = %{action: :extend, target: %{kind: :open_pr, number: 90}, evidence: %{}}

    assert {:noreply, _} = OverlapReviewer.handle_cast({:verdict, :dispatch, 10, review}, state)

    assert_received {:comment, 10, body}
    assert body =~ ~r/extend/i
    refute body =~ "consolidate"
    refute_received {:memory_tracker_state_update, _, _}
  end

  test "a survivor that depended on the duplicate loses only that edge" do
    FakeTracker.put("10", :blocked_by, ["11"])

    assert {:ok, %{dependents: []}} = TicketConsolidation.consolidate(opts(blocking_fun: fn "11" -> {:ok, ["10"]} end))
    assert FakeTracker.get("10").blocked_by == ["7"]
  end

  test "a fold into an open ticket names the consolidate command" do
    review = %{action: :fold, target: %{kind: :issue, number: 11}, evidence: %{}}

    assert Report.verdict(10, :dispatch, review).message =~ "aiur ticket consolidate 10 11"
  end
end
