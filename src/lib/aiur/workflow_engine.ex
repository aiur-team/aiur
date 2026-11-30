defmodule Aiur.WorkflowEngine do
  @moduledoc "Serializes workflow transitions and delivers durable stage effects for one project."

  use GenServer
  require Logger

  alias Aiur.{DecisionStore, Events, Issue, Project, Tracker, Workflow}
  alias Aiur.Orchestrator.DispatchPolicy
  alias Aiur.WorkflowEngine.{Effects, Runtime, Store}

  @interval 2_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, Project.carry(opts), name: Keyword.get(opts, :name, Project.via(__MODULE__)))

  @spec list_types(GenServer.server()) :: {:ok, [map()]} | {:error, term()}
  def list_types(server \\ Project.via(__MODULE__)), do: call(server, :types)

  @spec start(String.t(), String.t(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def start(type, ticket_id, server \\ Project.via(__MODULE__)) do
    with :ok <- validate_id(ticket_id),
         {:ok, [%Issue{id: ^ticket_id} = issue]} <- Tracker.fetch_issue_states_by_ids([ticket_id]),
         false <- DispatchPolicy.terminal_issue_state?(issue.state, DispatchPolicy.terminal_state_set()) do
      call(server, {:start, type, Map.take(issue, [:id, :identifier, :title, :url])})
    else
      {:ok, _} -> {:error, :not_found}
      true -> {:error, :terminal_ticket}
      {:error, _} = error -> error
    end
  end

  @spec show(String.t(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def show(ticket, server \\ Project.via(__MODULE__)), do: call(server, {:show, ticket})

  @spec work(String.t(), map(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def work(ticket, params, server \\ Project.via(__MODULE__)) do
    with {:ok, operation} <- work_operation(params), do: call(server, {:work, ticket, operation})
  end

  @impl true
  @spec init(keyword()) :: {:ok, map(), {:continue, :recover}}
  def init(opts) do
    Project.adopt(opts)

    state = %{
      root: opts[:root] || state_root(),
      definitions: opts[:definitions] || Path.join(Path.dirname(Workflow.workflow_file_path()), "workflows"),
      commands: opts[:commands] || DecisionStore,
      publish: opts[:publish] || (&Events.publish/3),
      interval: Keyword.get(opts, :interval, @interval),
      active: MapSet.new()
    }

    {:ok, state, {:continue, :recover}}
  end

  @impl true
  @spec handle_continue(:recover, map()) :: {:noreply, map()}
  def handle_continue(:recover, state) do
    active =
      with root when is_binary(root) <- state.root,
           {:ok, keys} <- Store.keys(root) do
        MapSet.new(keys)
      else
        _ -> MapSet.new()
      end

    send(self(), :reconcile)
    {:noreply, %{state | active: active}}
  end

  @impl true
  @spec handle_call(term(), GenServer.from(), map()) :: {:reply, term(), map()}
  def handle_call(:types, _from, state), do: {:reply, Store.definitions(state.definitions), state}
  def handle_call(_request, _from, %{root: nil} = state), do: {:reply, {:error, :workflow_state_unavailable}, state}

  def handle_call({:start, type, %{id: id} = ticket}, _from, state) do
    key = Store.key(id)

    result =
      case Store.read(state.root, key) do
        {:ok, %{"definition" => %{"id" => ^type}} = existing} -> {:ok, existing}
        {:ok, _} -> {:error, :workflow_exists}
        {:error, :not_found} -> create(state, key, type, ticket)
        {:error, _} = error -> error
      end

    reply(result, key, state, &public/1)
  end

  def handle_call({:show, id}, _from, state) do
    result = with :ok <- validate_id(id), {:ok, instance} <- Store.read(state.root, Store.key(id)), do: {:ok, public(instance)}
    {:reply, result, state}
  end

  def handle_call({:work, id, operation}, _from, state) do
    with :ok <- validate_id(id),
         key = Store.key(id),
         {:ok, instance} <- Store.read(state.root, key) do
      reply(change(state, key, instance, operation), key, state, &work_reply(&1, operation))
    else
      error -> {:reply, error, state}
    end
  end

  @impl true
  @spec handle_info(term(), map()) :: {:noreply, map()}
  def handle_info(:reconcile, state) do
    active = Enum.reduce(state.active, MapSet.new(), &reconcile_key(state, &1, &2))
    if state.interval, do: Process.send_after(self(), :reconcile, state.interval)
    {:noreply, %{state | active: active}}
  end

  def handle_info(_message, state), do: {:noreply, state}

  defp reconcile_key(state, key, active) do
    with {:ok, instance} <- Store.read(state.root, key),
         {:ok, updated} <- Effects.reconcile(instance, state, &change(state, key, &1, &2)),
         {:ok, updated} <- flush(state, key, updated) do
      if Enum.any?(updated["attempts"], &(&1["status"] == "waiting")), do: MapSet.put(active, key), else: active
    else
      {:error, :not_found} ->
        active

      {:error, reason} ->
        Logger.warning("Workflow reconciliation deferred key=#{key} reason=#{inspect(reason, limit: 6, printable_limit: 160)}")
        MapSet.put(active, key)
    end
  end

  defp flush(_state, _key, %{"events" => []} = instance), do: {:ok, instance}

  defp flush(state, key, instance) do
    with :ok <- Effects.publish(instance, state), do: persist(state, key, %{instance | "events" => []})
  end

  defp create(state, key, type, ticket) do
    with {:ok, definition} <- Store.definition(state.definitions, type),
         {:ok, instance} <- Runtime.run(%{op: "start", definition: definition, ticket: ticket, now: now()}) do
      persist(state, key, instance)
    end
  end

  defp change(state, key, instance, operation) do
    with {:ok, updated} <- Runtime.run(%{op: "change", instance: instance, operation: operation, now: now()}) do
      persist(state, key, updated)
    end
  end

  defp persist(state, key, instance) do
    with :ok <- Store.write(state.root, key, instance), do: {:ok, instance}
  end

  defp reply({:ok, instance}, key, state, project), do: {:reply, {:ok, project.(instance)}, %{state | active: MapSet.put(state.active, key)}}
  defp reply(error, _key, state, _project), do: {:reply, error, state}

  defp public(instance) do
    instance |> Map.delete("events") |> Map.update!("attempts", &Enum.map(&1, fn attempt -> update_in(attempt, ["lease"], fn lease -> lease && Map.delete(lease, "token") end) end))
  end

  defp work_reply(instance, %{op: "claim", attempt: id}) do
    %{"lease" => lease} = Enum.find(instance["attempts"], &(&1["id"] == id))
    %{"instance" => public(instance), "lease" => lease}
  end

  defp work_reply(instance, _operation), do: public(instance)

  defp work_operation(%{"op" => op, "attempt" => attempt} = params) when op in ["claim", "complete"] and is_binary(attempt) and byte_size(attempt) == 36 do
    token = params["token"]
    output = params["output"]

    if (is_nil(token) and op == "claim") or (is_binary(token) and byte_size(token) == 36) do
      if byte_size(Jason.encode!(output)) <= 64_000,
        do: {:ok, %{op: op, attempt: attempt, token: token, output: output}},
        else: {:error, {:invalid_workflow, "stage output exceeds 64 KB"}}
    else
      {:error, {:invalid_workflow, "invalid stage lease token"}}
    end
  end

  defp work_operation(_params), do: {:error, {:invalid_workflow, "expected claim or complete for an attempt"}}

  defp validate_id(id) when is_binary(id) do
    if Regex.match?(~r/\A[A-Za-z0-9][A-Za-z0-9_-]{0,79}\z/, id), do: :ok, else: {:error, {:invalid_workflow, "invalid tracker ticket ID"}}
  end

  defp validate_id(_id), do: {:error, {:invalid_workflow, "invalid tracker ticket ID"}}

  defp state_root do
    case Project.state_dir() do
      {:ok, root} -> Path.join(root, "workflow-instances")
      _ -> nil
    end
  end

  defp now, do: DateTime.utc_now() |> DateTime.to_iso8601()

  defp call(server, message) do
    GenServer.call(server, message, 20_000)
  catch
    :exit, _reason -> {:error, :workflow_engine_unavailable}
  end
end
