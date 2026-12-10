defmodule Aiur.TicketLedger.HoldSchedule do
  @moduledoc "Restart-persistent action deadlines for observed operator holds."

  alias Aiur.Config.Paths
  alias Aiur.{Issue, JsonStore, Project}

  @spec due?(Issue.t(), [String.t()], DateTime.t(), keyword()) :: boolean()
  def due?(issue, labels, now, opts) do
    with {:ok, path} <- path(issue, opts),
         {:ok, %{"labels" => ^labels} = entry} <- JsonStore.read(path, %{}) do
      due_entry?(entry, issue.updated_at, now)
    else
      _missing -> true
    end
  end

  @spec record(Issue.t(), [String.t()], integer() | nil, keyword()) :: :ok | {:error, term()}
  def record(issue, labels, next_at, opts) do
    with {:ok, path} <- path(issue, opts) do
      JsonStore.write(path, %{"labels" => labels, "next_at" => next_at, "updated_at" => stamp(issue.updated_at)}, mode: 0o600)
    end
  end

  defp due_entry?(%{"next_at" => at}, _updated_at, now) when is_integer(at), do: at <= DateTime.to_unix(now, :millisecond)

  # Without an actionable deadline, retry only when the listing has changed.
  defp due_entry?(%{"next_at" => nil, "updated_at" => previous}, %DateTime{} = updated_at, _now), do: previous != stamp(updated_at)
  defp due_entry?(_entry, _updated_at, _now), do: true

  defp stamp(nil), do: nil
  defp stamp(time), do: DateTime.to_iso8601(time)

  defp path(issue, opts) do
    with {:ok, directory} <- Keyword.get_lazy(opts, :hold_directory, &state_directory/0) do
      key = Base.url_encode64(issue.id, padding: false)
      {:ok, Path.join([directory, "operator-hold-schedules", key <> ".json"])}
    end
  end

  defp state_directory do
    if Project.Context.current(), do: Project.state_dir(), else: Paths.runtime_state_dir()
  end
end
