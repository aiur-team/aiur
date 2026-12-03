defmodule AiurWeb.Build.IndexSupervisor do
  @moduledoc """
  Starts a fresh build index subtree after an application supervision cascade.
  The inner supervisor limits index restarts without spending the application's
  restart budget (#4750).
  """
  use Supervisor
  alias AiurWeb.Build.Index

  @spec start_link(keyword()) :: Supervisor.on_start()
  def start_link(opts \\ []), do: Supervisor.start_link(__MODULE__, opts)

  @impl true
  def init(opts) do
    # Inside a project tree the index registers under that project, so its reads resolve the project's servers.
    index_opts = opts |> Keyword.put_new(:idle_without_subscribers?, true) |> Keyword.put_new(:name, Aiur.Project.name(Index))

    # If the index exhausts its retries, leave the subtree down until the next cascade.
    workers = %{
      id: :index_workers,
      start: {Supervisor, :start_link, [[{Index, index_opts}], [strategy: :one_for_one, max_restarts: 10, max_seconds: 60]]},
      restart: :temporary,
      type: :supervisor
    }

    Supervisor.init([workers], strategy: :one_for_one)
  end
end
