defmodule Aiur.MainLineBuild.Cache do
  @moduledoc "Refreshes dashboard build status off the request path."
  use GenServer

  alias Aiur.MainLineBuild

  @refresh_ms :timer.minutes(1)

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts)

  @spec line(atom()) :: String.t()
  def line(table \\ __MODULE__) do
    case :ets.lookup(table, :line) do
      [{:line, line}] -> line
      [] -> "Build freshness unavailable"
    end
  rescue
    ArgumentError -> "Build freshness unavailable"
  end

  @impl true
  def init(opts) do
    table = Keyword.get(opts, :table, __MODULE__)
    :ets.new(table, [:named_table, :protected, read_concurrency: true])
    read = Keyword.get(opts, :read, &read_current/0)
    {:ok, {table, read}, {:continue, :refresh}}
  end

  @impl true
  def handle_continue(:refresh, state), do: handle_info(:refresh, state)

  @impl true
  def handle_info(:refresh, {table, read} = state) do
    true = :ets.insert(table, {:line, read.()})
    Process.send_after(self(), :refresh, @refresh_ms)
    {:noreply, state}
  end

  defp read_current, do: MainLineBuild.current() |> MainLineBuild.status_line()
end
