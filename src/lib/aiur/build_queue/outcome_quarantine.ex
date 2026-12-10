defmodule Aiur.BuildQueue.OutcomeQuarantine do
  @moduledoc false
  require Logger

  alias Aiur.BuildQueue.{Codec, Model}
  alias Aiur.{Fs, Signal}

  @spec recover(map()) :: {:ok, Model.t(), [map()]} | {:error, term()}
  def recover(%{"intents" => intents} = persisted) do
    {intents, rejected} = Enum.map_reduce(intents, [], &recover_intent/2)

    with {:ok, document} <- Model.decode(%{persisted | "intents" => intents}) do
      {:ok, document, Enum.reverse(rejected)}
    end
  end

  defp recover_intent(%{"outcome" => %{"error" => reason}} = row, rejected) do
    case Codec.decode_error_reason(reason) do
      {:ok, _} ->
        {row, rejected}

      :error ->
        # The error envelope is evidence that this intent already finished unsuccessfully.
        replacement = "quarantined outcome" |> :erlang.term_to_binary() |> Base.encode64()
        {%{row | "outcome" => %{"error" => replacement}}, [row | rejected]}
    end
  end

  defp recover_intent(row, rejected), do: {row, rejected}

  @spec archive(Path.t(), [map()]) :: :ok | {:error, term()}
  def archive(_path, []), do: :ok

  def archive(path, rejected) do
    body = Jason.encode!(rejected)
    digest = Base.encode16(:crypto.hash(:sha256, body), case: :lower)
    archive = path <> ".outcomes-#{digest}.json"

    case File.read(archive) do
      {:ok, ^body} -> Fs.sync_directory(Path.dirname(path))
      {:error, :enoent} -> write_archive(archive, body, length(rejected))
      _ -> {:error, :outcome_archive_unavailable}
    end
  end

  defp write_archive(path, body, count) do
    with :ok <- Fs.atomic_write(path, body, fsync: true, mode: 0o600),
         :ok <- Fs.sync_directory(Path.dirname(path)) do
      message = "Archived #{count} unreadable build queue intent outcomes in #{Path.basename(path)}. The affected intents remain recorded as failures."
      Logger.warning(message)
      notify(message)
      :ok
    end
  end

  # Alert delivery is advisory once the original bytes are safely archived.
  defp notify(message) do
    case Signal.alert("system.queue.attention.outcomes_quarantined", message: message, needs_attention: true, severity: "warning", durable: true, refs_only: true) do
      :ok -> :ok
      {:error, reason} -> Logger.warning("Could not publish queue outcome quarantine attention: #{inspect(reason)}")
    end
  end
end
