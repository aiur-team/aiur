defmodule Aiur.AgentEnvironment.UserSlice.Supervisor do
  @moduledoc "Restarts the optional CPU-weight manager without restarting project workers."
  use Supervisor

  alias Aiur.AgentEnvironment.UserSlice

  @spec start_link(keyword()) :: Supervisor.on_start()
  def start_link(opts \\ []), do: Supervisor.start_link(__MODULE__, opts)

  @impl true
  def init(opts), do: Supervisor.init([{UserSlice, opts}], strategy: :one_for_one)
end
