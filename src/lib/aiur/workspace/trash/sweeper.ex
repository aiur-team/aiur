defmodule Aiur.Workspace.Trash.Sweeper do
  @moduledoc "Sweeps closed workspaces after retention and periodically when no tickets close."

  use GenServer

  alias Aiur.{Config, Project}
  alias Aiur.Workspace.Trash

  @interval_ms :timer.hours(1)
  @debounce_ms :timer.seconds(5)

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts), do: GenServer.start_link(__MODULE__, Project.carry(opts), name: Aiur.Project.via(__MODULE__))

  @spec request(String.t() | nil) :: :ok
  def request(host), do: GenServer.cast(Project.whereis(__MODULE__), {:sweep, host})

  @impl true
  def init(opts) do
    :ok = Project.adopt(opts)
    Process.send_after(self(), :periodic, @debounce_ms)
    {:ok, MapSet.new()}
  end

  @impl true
  def handle_cast({:sweep, host}, pending) do
    unless MapSet.member?(pending, host), do: Process.send_after(self(), {:sweep, host}, @debounce_ms)
    {:noreply, MapSet.put(pending, host)}
  end

  @impl true
  def handle_info({:sweep, host}, pending) do
    if match?({:ok, _}, Config.settings()), do: Trash.sweep(host)
    {:noreply, MapSet.delete(pending, host)}
  end

  def handle_info(:periodic, pending) do
    Process.send_after(self(), :periodic, @interval_ms)

    case Config.settings() do
      {:ok, settings} -> Enum.each([nil | settings.worker.ssh_hosts], &request/1)
      {:error, _reason} -> :ok
    end

    {:noreply, pending}
  end
end
