defmodule Aiur.BrowserHarness.FixtureBuildDataset do
  @moduledoc false
  use Phoenix.Controller, formats: []
  alias Aiur.TestSupport.BuildHome.FixtureSource

  def configure(conn, %{"dataset" => dataset}) do
    if dataset in FixtureSource.datasets() do
      conn = Plug.Conn.fetch_query_params(conn)
      query = URI.encode_query(conn.query_params)

      conn
      |> Plug.Conn.put_session("fixture_dataset", dataset)
      |> redirect(to: "/build" <> if(query == "", do: "", else: "?" <> query))
    else
      conn |> Plug.Conn.put_resp_content_type("text/plain") |> Plug.Conn.send_resp(404, "unknown build fixture dataset")
    end
  end
end

defmodule Aiur.BrowserHarness.FixtureStreamdeckControl do
  @moduledoc """
  Lets one browser spec opt its own fixture server into a writable dashboard.

  Stream Deck key presses only reach the agent control facade when the
  dashboard is writable, so the operator-flow spec needs that gate open to
  prove a pause actually pauses. Every `run-browser-tests.mjs` invocation gets
  its own fixture server, so flipping it here cannot leak into another spec.
  """

  use Phoenix.Controller, formats: []

  import Plug.Conn

  alias Aiur.BrowserHarness.FixtureServer

  @modes %{"writable" => true, "read_only" => false}

  def configure(conn, %{"mode" => mode}) when is_map_key(@modes, mode) do
    Phoenix.Config.put(AiurWeb.Endpoint, :dashboard_writable, Map.fetch!(@modes, mode))
    FixtureServer.reset_streamdeck_pauses()

    conn
    |> put_resp_content_type("text/plain")
    |> send_resp(200, "streamdeck fixture control: #{mode}")
  end

  def configure(conn, _params), do: send_resp(conn, 404, "unknown streamdeck fixture control mode")
end

defmodule Aiur.BrowserHarness.CommandAnswerFixture do
  @moduledoc false
  use Phoenix.Controller, formats: []

  import Plug.Conn

  alias Aiur.Commands.Answering
  alias Aiur.DecisionStore
  alias Aiur.Events.IdGenerator

  @store __MODULE__.Store

  def configure(conn, params) do
    native? = params["native"] == "true"
    executor? = params["executor"] == "true"
    history? = params["history"] == "true"
    if history?, do: seed_history!()
    decision = seed_decision!(native?, executor?)
    if executor?, do: Phoenix.Config.put(AiurWeb.Endpoint, :decision_store, @store)
    Phoenix.Config.put(AiurWeb.Endpoint, :dashboard_writable, true)
    :persistent_term.put({__MODULE__, :join_delay_ms}, if(native? or history?, do: 0, else: 4_000))
    :persistent_term.put({__MODULE__, :join_state}, :waiting)
    sort = if history?, do: "?sort=command-history:command:asc", else: ""
    redirect(conn, to: "/commands/#{decision.decision_id}#{sort}")
  end

  def join_status(conn, _params) do
    json(conn, %{state: to_string(:persistent_term.get({__MODULE__, :join_state}, :waiting))})
  end

  def status(conn, _params) do
    case DecisionStore.get(:persistent_term.get({__MODULE__, :decision_id}), @store) do
      {:ok, decision} ->
        json(conn, %{
          decision_status: to_string(decision.decision_status),
          selected_option_id: decision.answer && decision.answer.selected_option_id,
          question_answers: question_answers(decision),
          actor: decision.answer && %{kind: to_string(decision.answer.actor.kind), id: decision.answer.actor.id}
        })

      _ ->
        send_resp(conn, 404, "Command fixture missing")
    end
  end

  def current(decision_id) do
    case :persistent_term.get({__MODULE__, :decision_id}, nil) do
      ^decision_id -> DecisionStore.get(decision_id, @store)
      _ -> :error
    end
  end

  # Only the seeded decision's URL mounts the real dashboard; other specs share this server.
  def configured?(%{"decision_id" => decision_id}), do: decision_id == :persistent_term.get({__MODULE__, :decision_id}, nil)
  def configured?(_params), do: false

  def join_delay_ms, do: :persistent_term.get({__MODULE__, :join_delay_ms}, 0)
  def join_started!, do: :persistent_term.put({__MODULE__, :join_state}, :joining)
  def join_completed!, do: :persistent_term.put({__MODULE__, :join_state}, :joined)

  def store_name, do: @store

  defp question_answers(%{questions: [_ | _] = questions, answer: answer}) when not is_nil(answer) do
    {:ok, answers} = Answering.decode_question_answers(questions, answer)
    answers
  end

  defp question_answers(_decision), do: nil

  defp seed_history! do
    decision = seed_decision!(false, false, "Earlier browser fixture Command")
    payload = %{"idempotency_key" => "fixture-history-#{decision.decision_id}", "expected_version" => decision.version, "option_id" => "approve"}
    {:ok, _accepted} = DecisionStore.answer(decision.decision_id, payload, [actor: %{kind: :operator, id: "history-fixture"}], @store)
  end

  defp seed_decision!(native?, executor?, question \\ nil) do
    unless Process.whereis(@store) do
      dir = Path.join(System.tmp_dir!(), "aiur-browser-command-answer-#{System.unique_integer([:positive])}")
      File.mkdir_p!(dir)

      unless Process.whereis(IdGenerator) do
        {:ok, id_generator} = IdGenerator.start_link(path: Path.join(dir, "event-id.json"))
        Process.unlink(id_generator)
      end

      {:ok, pid} =
        DecisionStore.start_link(
          name: @store,
          state_dir: dir,
          dispatcher: fn _decision, _opts -> {:ok, %{status: :accepted}} end,
          dispatch_delay_ms: 60_000,
          filesystem_sync_fun: fn -> :ok end
        )

      Process.unlink(pid)
      System.at_exit(fn _ -> Aiur.TestCleanup.rm_rf!(dir) end)
    end

    question = question || if executor?, do: "Should the Executor continue the browser fixture?", else: "Should the browser fixture record this operator decision?"
    ticket = if executor?, do: %{identifier: "executor"}, else: %{identifier: "BROWSER-5149", title: "Browser answer fixture", url: "https://example.invalid/5149"}
    requester = if executor?, do: [requester: %{kind: :executor, executor_id: "operator"}, origin: :executor_cli], else: []

    {:ok, %{decision: decision}} =
      DecisionStore.request(
        %{
          "source_id" => "browser-answer-#{System.unique_integer([:positive])}",
          "question" => question,
          "blocking" => true,
          "authority" => "human_required",
          "reversibility" => "reversible",
          "context" => %{"authority_basis" => "security"},
          "options" => [%{"id" => "approve", "label" => "Approve"}]
        },
        [
          ticket: ticket,
          source: %{agent_id: "browser-fixture", session_id: "browser-fixture", event_id: nil},
          questions: if(native?, do: questions(), else: [])
        ] ++ requester,
        @store
      )

    :persistent_term.put({__MODULE__, :decision_id}, decision.decision_id)
    decision
  end

  defp questions do
    [
      %{question_id: "q1", question: "Which release strategy?", options: [%{id: "safe", label: "Safe rollout"}, %{id: "fast", label: "Fast rollout"}], allow_other: false},
      %{question_id: "q2", question: "Which targets?", options: [%{id: "a", label: "Alpha"}, %{id: "b", label: "Beta"}], multi_select: true, allow_other: true}
    ]
  end
end

defmodule Aiur.BrowserHarness.BuildCommandFixture do
  @moduledoc """
  Seeds the design's Command (J:206 `a3`, fixture ticket 601) for the build
  modal's Command card spec. Each call starts a fresh store, so scenarios never
  see an earlier spec's answer; discovered home suites get their own server.
  """
  use Phoenix.Controller, formats: []

  import Plug.Conn

  alias Aiur.DecisionStore
  alias Aiur.Events.IdGenerator

  @design [%{"id" => "persist", "label" => "Persist to disk, rehydrate on boot"}, %{"id" => "local", "label" => "Keep process-local"}]
  @question "Should in-flight retries be restored after a daemon restart, or stay process-local?"
  @hostile "<img src=x onerror=window.__x=1>"
  @scenarios %{
    "answerable" => {true, @question, @design},
    "read_only" => {false, @question, @design},
    "hostile" => {true, @hostile, [%{"id" => "persist", "label" => @hostile}, %{"id" => "local", "label" => "Keep process-local"}]},
    "zero" => {true, @question, []}
  }

  def configure(conn, %{"scenario" => scenario}) when is_map_key(@scenarios, scenario) do
    {writable, question, options} = Map.fetch!(@scenarios, scenario)
    store = start_store!()
    request!(store, question, options)
    Phoenix.Config.put(AiurWeb.Endpoint, :decision_store, store)
    Phoenix.Config.put(AiurWeb.Endpoint, :dashboard_writable, writable)
    json(conn, %{store: inspect(store)})
  end

  def configure(conn, _params), do: send_resp(conn, 404, "unknown build command fixture scenario")

  def answer(conn, %{"option" => option}) do
    store = AiurWeb.Endpoint.config(:decision_store)
    {:ok, %{decisions: [decision | _]}} = Aiur.DecisionQuery.list(%{"ticket" => "601", "lifecycle" => "open"}, store: store)
    payload = %{"idempotency_key" => "fixture-#{System.unique_integer([:positive])}", "expected_version" => decision.version, "option_id" => option}
    {:ok, _accepted} = DecisionStore.answer(decision.decision_id, payload, [actor: %{kind: :operator, id: "elsewhere"}], store)
    Aiur.DecisionPubSub.broadcast_changed(decision.decision_id, decision.version + 1)
    json(conn, %{decision_id: decision.decision_id})
  end

  def state(conn, _params) do
    store = AiurWeb.Endpoint.config(:decision_store)
    {:ok, page} = Aiur.DecisionQuery.list(%{"ticket" => "601"}, store: store)
    json(conn, Enum.map(page.decisions, &%{status: to_string(&1.decision_status), option_id: &1.answer && &1.answer.selected_option_id, actor: &1.answer && &1.answer.actor.id}))
  end

  defp start_store! do
    dir = Path.join(System.tmp_dir!(), "aiur-browser-build-command-#{System.unique_integer([:positive])}")
    File.mkdir_p!(dir)

    unless Process.whereis(IdGenerator) do
      {:ok, id_generator} = IdGenerator.start_link(path: Path.join(dir, "event-id.json"))
      Process.unlink(id_generator)
    end

    name = Module.concat(__MODULE__, "Store#{System.unique_integer([:positive])}")

    {:ok, pid} =
      DecisionStore.start_link(name: name, state_dir: dir, dispatcher: fn _decision, _opts -> {:ok, %{status: :accepted}} end, dispatch_delay_ms: 60_000, filesystem_sync_fun: fn -> :ok end)

    Process.unlink(pid)
    System.at_exit(fn _ -> Aiur.TestCleanup.rm_rf!(dir) end)
    name
  end

  defp request!(store, question, options) do
    request = %{"question" => question, "blocking" => true, "reversibility" => "reversible", "options" => options}
    request = if options == [], do: request, else: Map.put(request, "recommendation", %{"option_id" => "persist", "reason" => "Restarts are routine"})

    {:ok, _decision} =
      DecisionStore.request(
        request,
        [ticket: %{identifier: "601", title: "Persist retry state across restarts", url: nil}, source: %{agent_id: "claude-601", session_id: "fixture-601", event_id: nil}],
        store
      )
  end
end
