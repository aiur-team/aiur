defmodule AiurWeb.Build.IndexSource do
  @moduledoc "Build home reads over the shared index; financial values remain per socket."
  @behaviour AiurWeb.Build.DataSource
  alias Aiur.BuildOrder.Index, as: Core
  alias AiurWeb.Build.{Freshness, Index, Usage}
  alias AiurWeb.EndpointConfig

  @impl true
  def subscribe(opts) do
    with :ok <- Index.subscribe(Keyword.get(opts, :server, Index), Keyword.get(opts, :subscriber, self())),
         :ok <- Keyword.get(opts, :index_subscribe, &Core.subscribe/0).() do
      usage = Keyword.get(opts, :usage, Usage)
      usage.subscribe(Keyword.get(opts, :financial, :locked))
    end
  end

  @impl true
  def snapshot(opts) do
    Process.delete(:build_read_steps)

    with {:ok, data} <- step(:index_window, fn -> window(opts) end) do
      usage = Keyword.get(opts, :usage, Usage)
      freshness = Keyword.get(opts, :freshness, Freshness)

      snapshot =
        Map.merge(data, %{
          usage: step(:usage, fn -> read_usage(usage, opts) end),
          daemon: data.daemon || step(:daemon, fn -> freshness.read_daemon(opts) end),
          writable: EndpointConfig.get(:dashboard_writable) == true
        })

      {:ok, snapshot}
    end
  end

  # A slow usage read must not cost the whole snapshot its 5 s cap (#8247); the usage tick refills it.
  defp read_usage(usage, opts) do
    task = Task.async(fn -> usage.read(Keyword.get(opts, :financial, :locked), opts) end)

    case Task.yield(task, Keyword.get(opts, :usage_timeout, 1_500)) || Task.shutdown(task, :brutal_kill) do
      {:ok, block} -> block
      _timeout -> %{state: "unavailable", observed_at: nil, reason: "usage_read_timeout"}
    end
  end

  defp window(opts),
    do:
      guard(fn ->
        Index.window(server(opts), Keyword.get(opts, :time_zone, "Etc/UTC"), timeout(opts))
      end)

  # Read.safe_read reads these timings from the task's dictionary when it hits its cap.
  defp step(name, fun) do
    started = System.monotonic_time(:millisecond)
    Process.put(:build_read_step, name)
    result = fun.()

    Process.put(:build_read_steps, [
      {name, System.monotonic_time(:millisecond) - started} | Process.get(:build_read_steps, [])
    ])

    result
  end

  @impl true
  def daemon(opts) do
    # ponytail: a mount waits on this call; 1 s caps it, and a busy index falls back to "unknown".
    case guard(fn -> GenServer.call(server(opts), :daemon, 1_000) end) do
      %{} = block -> block
      _ -> nil
    end
  end

  @impl true
  def last_agents(opts) do
    case guard(fn -> GenServer.call(server(opts), :last_agent_snapshot, 1_000) end) do
      {:ok, snapshot} -> {:ok, snapshot}
      {:error, _reason} = error -> error
      _ -> {:error, :unavailable}
    end
  end

  @impl true
  def earlier(before, zone, opts),
    do: call({:earlier, before, zone, Keyword.get(opts, :days, 1)}, opts)

  @impl true
  def ticket(id, opts), do: call({:ticket, id}, opts)

  @impl true
  def unit_row(id, opts), do: call({:unit_row, id}, opts)

  @impl true
  defdelegate ticket_doc_identity(id, opts), to: AiurWeb.Build.TicketDoc, as: :live_identity

  defp call(message, opts),
    do: guard(fn -> GenServer.call(server(opts), message, timeout(opts)) end)

  defp guard(fun) do
    fun.()
  catch
    :exit, {:timeout, _} -> {:error, :timeout}
    :exit, _ -> {:error, :index_not_running}
  end

  # Projects mode runs one index per project tree; `whereis/1` follows the request's project.
  defp server(opts), do: Keyword.get_lazy(opts, :server, fn -> Aiur.Project.whereis(Index) end)
  defp timeout(opts), do: Keyword.get(opts, :timeout, 4_000)
end
