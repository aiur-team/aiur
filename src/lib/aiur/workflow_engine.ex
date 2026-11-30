defmodule Aiur.WorkflowEngine do
  @moduledoc "Supervises the workflow runtime and bridges project-local daemon services."

  use GenServer

  alias Aiur.{DecisionStore, Events, Project, Workflow}
  alias Aiur.WorkflowEngine.{Host, Runtime}

  @interval 2_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, Project.carry(opts), name: Keyword.get(opts, :name, Project.via(__MODULE__)))

  @spec list_types(GenServer.server()) :: {:ok, [map()]} | {:error, term()}
  def list_types(server \\ Project.via(__MODULE__)), do: call(server, %{op: "types"})

  @spec start(String.t(), String.t(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def start(type, ticket, server \\ Project.via(__MODULE__)), do: call(server, %{op: "start", type: type, ticket: ticket})

  @spec start(String.t(), String.t(), map(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def start(type, ticket, origin, server) do
    call(server, Map.merge(Map.take(origin, ["request_ref", "interpretation"]), %{"op" => "start", "type" => type, "ticket" => ticket}))
  end

  @spec timing(String.t(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def timing(ticket, server \\ Project.via(__MODULE__)), do: call(server, %{op: "timing", ticket: ticket})

  @spec edit_interpretation(String.t(), String.t() | nil, GenServer.server()) :: {:ok, map()} | {:error, term()}
  def edit_interpretation(ticket, interpretation, server \\ Project.via(__MODULE__)),
    do: call(server, %{op: "interpretation", ticket: ticket, interpretation: interpretation})

  @spec show(String.t(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def show(ticket, server \\ Project.via(__MODULE__)), do: call(server, %{op: "show", ticket: ticket})

  @spec work(String.t(), map(), GenServer.server()) :: {:ok, map()} | {:error, term()}
  def work(ticket, params, server \\ Project.via(__MODULE__)), do: call(server, %{op: "work", ticket: ticket, params: params})

  @impl true
  @spec init(keyword()) :: {:ok, map(), {:continue, :connect}}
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
      request_time: opts[:request_time] || fn _id, _pos -> {:ok, nil} end
    }

    {:ok, %{settings: settings, host: host, port: nil, pending: %{}, fragments: []}, {:continue, :connect}}
  end

  @impl true
  @spec handle_continue(:connect, map()) :: {:noreply, map()}
  def handle_continue(:connect, state), do: {:noreply, connect(state)}

  @impl true
  @spec handle_call(map(), GenServer.from(), map()) :: {:reply, {:error, term()}, map()} | {:noreply, map()}
  def handle_call(_request, _from, %{port: nil} = state), do: {:reply, {:error, :workflow_engine_unavailable}, state}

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
    Enum.each(state.pending, fn {_id, from} -> GenServer.reply(from, {:error, :workflow_engine_unavailable}) end)
    retry_connect()
    {:noreply, %{state | port: nil, pending: %{}, fragments: []}}
  end

  def handle_info(:connect, %{port: nil} = state), do: {:noreply, connect(state)}
  def handle_info(_message, state), do: {:noreply, state}

  defp receive_frame(%{"host" => request}, state) do
    unless Runtime.send_frame(state.port, Host.reply(request, state.host)) do
      Runtime.send_frame(state.port, %{host_reply: nil, error: :workflow_host_unavailable})
    end

    state
  end

  defp receive_frame(%{"id" => id} = message, state) do
    {from, pending} = Map.pop(state.pending, id)
    if from, do: GenServer.reply(from, Runtime.result(message))
    %{state | pending: pending}
  end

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
