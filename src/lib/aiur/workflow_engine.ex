defmodule Aiur.WorkflowEngine do
  @moduledoc "Supervises the workflow runtime and bridges project-local daemon services."

  use GenServer

  alias Aiur.{DecisionStore, Events, Project, Tracker, Workflow}
  alias Aiur.WorkflowEngine.{Expedite, Host, RequestContext, Runtime, WorkerStage}

  @interval 2_000

  alias Aiur.WorkflowEngine.StageRelease

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, Project.carry(opts), name: Keyword.get(opts, :name, Project.via(__MODULE__)))

  @spec list_types(GenServer.server()) :: {:ok, [map()]} | {:error, term()}
  def list_types(server \\ Project.via(__MODULE__)), do: call(server, %{op: "types"})

  @spec start(String.t(), String.t(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def start(type, ticket, server \\ Project.via(__MODULE__)), do: call(server, %{op: "start", type: type, ticket: ticket})

  @spec start(String.t(), String.t(), map(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def start(type, ticket, origin, server) do
    call(server, Map.merge(Map.take(origin, ["request_ref", "interpretation", "skip", "review"]), %{"op" => "start", "type" => type, "ticket" => ticket}))
  end

  @doc "Lists every workflow instance with the stages it is currently in."
  @spec instances(GenServer.server()) :: {:ok, [map()]} | {:error, term()}
  def instances(server \\ Project.via(__MODULE__)), do: call(server, %{op: "instances"})

  @doc "Re-reads which tickets have a ready or running work stage (see `Aiur.WorkflowEngine.StageRelease`)."
  @spec refresh_stage_release(GenServer.server()) :: :ok | {:error, term()}
  def refresh_stage_release(server \\ Project.via(__MODULE__)), do: call(server, :refresh_stage_release)

  @spec timing(String.t(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def timing(ticket, server \\ Project.via(__MODULE__)), do: call(server, %{op: "timing", ticket: ticket})

  @spec edit_interpretation(String.t(), String.t() | nil, GenServer.server()) :: {:ok, map()} | {:error, term()}
  def edit_interpretation(ticket, interpretation, server \\ Project.via(__MODULE__)),
    do: call(server, %{op: "interpretation", ticket: ticket, interpretation: interpretation})

  @spec show(String.t(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def show(ticket, server \\ Project.via(__MODULE__)), do: call(server, %{op: "show", ticket: ticket})

  @spec work(String.t(), map(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def work(ticket, params, server \\ Project.via(__MODULE__)), do: call(server, %{op: "work", ticket: ticket, params: params})

  @doc "Runs an `aiur_workflow_stage` operation for the worker's own ticket."
  @spec worker_stage(String.t(), map()) :: {:ok, term()} | {:error, term()}
  defdelegate worker_stage(ticket, params), to: WorkerStage, as: :run

  @doc "First-turn guidance naming the ticket's current workflow stages."
  @spec stage_prompt(String.t()) :: String.t()
  defdelegate stage_prompt(ticket), to: WorkerStage, as: :prompt

  @doc false
  @spec review_policy(map(), GenServer.server()) :: {:ok, term()} | {:error, term()}
  def review_policy(request, server \\ Project.via(__MODULE__)), do: call(server, request)

  @doc false
  @spec operator_holds(map(), GenServer.server()) :: {:ok, term()} | {:error, term()}
  def operator_holds(request, server \\ Project.via(__MODULE__)), do: call(server, Map.put(request, :op, "operator_hold.evaluate"))

  @doc false
  @spec start_policy_session() :: GenServer.on_start()
  def start_policy_session, do: GenServer.start_link(__MODULE__, :policy_session)

  @doc "Classifies a dispatch candidate using the workflow runtime. Call from a dispatch validation task."
  @spec classify_expedite(Aiur.Issue.t(), GenServer.server()) :: Aiur.Issue.t()
  def classify_expedite(issue, server \\ Project.via(__MODULE__)), do: Expedite.classify(issue, server)

  @doc "Records a classified expedite run before the worker starts its assignment."
  @spec record_expedite(Aiur.Issue.t(), GenServer.server()) :: :ok | {:error, term()}
  def record_expedite(issue, server \\ Project.via(__MODULE__))

  def record_expedite(%Aiur.Issue{id: id, expedite_work: work} = issue, server) when is_binary(work) do
    case call(server, %{op: "expedite_record", ticket: id, issue: Map.take(issue, [:id, :identifier, :title, :url])}) do
      {:ok, %{"mode" => "expedite"}} -> :ok
      {:ok, %{"mode" => "normal"}} -> {:error, :expedite_no_longer_eligible}
      {:error, _reason} = error -> error
    end
  end

  def record_expedite(%Aiur.Issue{}, _server), do: :ok

  @spec check_expedite_pr(String.t(), term(), Path.t() | nil, String.t() | nil, keyword()) :: :ok | {:error, term()}
  defdelegate check_expedite_pr(id, pr, workspace, worker_host, opts), to: Expedite, as: :check_pr

  @spec expedite_eligibility(String.t(), map(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def expedite_eligibility(id, facts, server), do: call(server, %{op: "expedite_eligibility", ticket: id, facts: facts})

  @spec expedite_pr(String.t(), map() | nil, GenServer.server()) :: {:ok, map()} | {:error, term()}
  def expedite_pr(id, facts, server), do: call(server, %{op: "expedite_pr", ticket: id, pr: facts})

  @impl true
  @spec init(keyword() | :policy_session) :: {:ok, map(), {:continue, :connect}}
  def init(:policy_session) do
    {:ok, %{settings: %{root: nil, definitions: "", interval: nil}, host: %{}, port: nil, pending: %{}, fragments: []}, {:continue, :connect}}
  end

  def init(opts) do
    Project.adopt(opts)

    settings = %{
      root: opts[:root] || state_root(),
      definitions: opts[:definitions] || Path.join(Path.dirname(Workflow.workflow_file_path()), "workflows"),
      interval: Keyword.get(opts, :interval, @interval)
    }

    host = %{
      commands: opts[:commands] || DecisionStore,
      publish: opts[:publish] || (&Events.publish/3),
      request_time: opts[:request_time] || fn _id, _pos -> {:ok, nil} end,
      comments: opts[:comments] || (&Tracker.fetch_classified_issue_comments/1),
      evidence: opts[:evidence] || (&RequestContext.required_evidence/2)
    }

    StageRelease.create_table()
    if settings.interval, do: Process.send_after(self(), :refresh_stage_release, settings.interval)

    {:ok, %{settings: settings, host: host, port: nil, pending: %{}, fragments: []}, {:continue, :connect}}
  end

  @impl true
  @spec handle_continue(:connect, map()) :: {:noreply, map()}
  def handle_continue(:connect, state), do: {:noreply, connect(state)}

  @impl true
  @spec handle_call(map(), GenServer.from(), map()) :: {:reply, {:error, term()}, map()} | {:noreply, map()}
  def handle_call(_request, _from, %{port: nil} = state), do: {:reply, {:error, :workflow_engine_unavailable}, state}

  def handle_call(:refresh_stage_release, from, state), do: {:noreply, request_stage_release(state, from)}

  def handle_call(request, from, state) do
    id = System.unique_integer([:positive]) |> Integer.to_string()

    if Runtime.send_frame(state.port, %{id: id, request: request}) do
      {:noreply, put_in(state.pending[id], from)}
    else
      {:reply, {:error, :workflow_engine_unavailable}, state}
    end
  end

  @impl true
  @spec handle_info(term(), map()) :: {:noreply, map()}
  def handle_info({port, {:data, {:noeol, line}}}, %{port: port} = state), do: {:noreply, %{state | fragments: [line | state.fragments]}}

  def handle_info({port, {:data, {:eol, line}}}, %{port: port} = state) do
    message = [line | state.fragments] |> Enum.reverse() |> IO.iodata_to_binary() |> Jason.decode!()
    {:noreply, receive_frame(message, %{state | fragments: []})}
  end

  def handle_info({port, {:exit_status, _status}}, %{port: port} = state) do
    Enum.each(state.pending, fn {_id, from} -> deliver(from, {:error, :workflow_engine_unavailable}) end)
    # Without the engine, no stage may keep releasing its ticket from a parent hold.
    StageRelease.publish({:error, :workflow_engine_unavailable})
    retry_connect()
    {:noreply, %{state | port: nil, pending: %{}, fragments: []}}
  end

  def handle_info(:connect, %{port: nil} = state), do: {:noreply, connect(state)}

  def handle_info(:refresh_stage_release, state) do
    Process.send_after(self(), :refresh_stage_release, state.settings.interval)
    {:noreply, if(state.port, do: request_stage_release(state, nil), else: state)}
  end

  def handle_info(_message, state), do: {:noreply, state}

  defp receive_frame(%{"host" => request}, state) do
    unless Runtime.send_frame(state.port, Host.reply(request, state.host)) do
      Runtime.send_frame(state.port, %{host_reply: nil, error: :workflow_host_unavailable})
    end

    state
  end

  defp receive_frame(%{"id" => id} = message, state) do
    {from, pending} = Map.pop(state.pending, id)
    deliver(from, Runtime.result(message))
    %{state | pending: pending}
  end

  defp request_stage_release(state, from) do
    id = System.unique_integer([:positive]) |> Integer.to_string()

    if state.port && Runtime.send_frame(state.port, %{id: id, request: %{op: "instances"}}) do
      put_in(state.pending[id], {:stage_release, from})
    else
      deliver({:stage_release, from}, {:error, :workflow_engine_unavailable})
      state
    end
  end

  defp deliver({:stage_release, from}, result) do
    StageRelease.publish(result)
    if from, do: GenServer.reply(from, with({:ok, _} <- result, do: :ok))
  end

  defp deliver(nil, _result), do: :ok
  defp deliver(from, result), do: GenServer.reply(from, result)

  defp connect(state) do
    case Runtime.open(state.settings) do
      nil ->
        retry_connect()
        state

      port ->
        %{state | port: port}
    end
  end

  defp retry_connect, do: Process.send_after(self(), :connect, @interval)

  defp state_root do
    case Project.state_dir() do
      {:ok, root} -> Path.join(root, "workflow-instances")
      _ -> nil
    end
  end

  defp call(server, request) do
    GenServer.call(server, request, 20_000)
  catch
    :exit, _reason -> {:error, :workflow_engine_unavailable}
  end
end
