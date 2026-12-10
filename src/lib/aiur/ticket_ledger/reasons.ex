defmodule Aiur.TicketLedger.Reasons do
  @moduledoc "Restart-persistent waiting evidence and the reason projection for fleet rows."

  alias Aiur.Config.Paths
  alias Aiur.GitHub.Labels
  alias Aiur.JsonStore
  alias Aiur.Orchestrator.DispatchPolicy
  alias Aiur.Project

  @ci ~w(merge-queued ci-red)
  @runtime_pauses ~w(paused-agent paused-decision paused-usage-limit)
  @fallback "rate-limit-fallback"

  @spec suffixes() :: [String.t()]
  def suffixes, do: Labels.reason_modifier_suffixes() ++ [@fallback]

  @spec replace_ci(String.t(), [String.t()], keyword()) :: :ok | {:error, term()}
  def replace_ci(identifier, desired, opts \\ []) do
    if desired -- @ci == [], do: update(identifier, @ci, desired, opts), else: {:error, {:invalid_ci_reasons, desired}}
  end

  @spec update(String.t(), [String.t()], [String.t()], keyword()) :: :ok | {:error, term()}
  def update(identifier, remove, add, opts \\ []) do
    change(identifier, opts, fn entry ->
      reasons = (entry["reasons"] || []) -- remove
      Map.put(entry, "reasons", Enum.uniq(reasons ++ add))
    end)
  end

  @spec present(String.t(), keyword()) :: [String.t()]
  def present(identifier, opts \\ []) do
    case read(identifier, opts) do
      {:ok, entry} ->
        reasons = entry["reasons"] || []
        if is_binary(entry["fallback"]), do: reasons ++ [@fallback], else: reasons

      {:error, _reason} ->
        []
    end
  end

  @spec fallback(String.t(), keyword()) :: {:ok, String.t() | false | nil} | {:error, term()}
  def fallback(identifier, opts \\ []) do
    with {:ok, entry} <- read(identifier, opts), do: {:ok, entry["fallback"]}
  end

  @spec record_fallback(String.t(), String.t() | false | nil, keyword()) :: :ok | {:error, term()}
  def record_fallback(identifier, backend, opts \\ []) do
    change(identifier, opts, &Map.put(&1, "fallback", backend))
  end

  @doc "Whether the ticket's pending rework is only a rebase (#8801)."
  @spec rebase_only?(String.t(), keyword()) :: boolean()
  def rebase_only?(identifier, opts \\ []), do: match?({:ok, %{"rebase_only" => true}}, read(identifier, opts))

  @doc "Every ticket recorded as rebase-only; read once when the in-memory marks start."
  @spec rebase_only_identifiers(keyword()) :: [String.t()]
  def rebase_only_identifiers(opts \\ []) do
    with {:ok, directory} <- Keyword.get_lazy(opts, :directory, &state_directory/0),
         {:ok, files} <- File.ls(Path.join(directory, "ticket-reasons")) do
      for file <- files,
          Path.extname(file) == ".json",
          {:ok, identifier} <- [Base.url_decode64(Path.rootname(file), padding: false)],
          rebase_only?(identifier, opts),
          do: identifier
    else
      _ -> []
    end
  end

  @spec record_rebase_only(String.t(), boolean(), keyword()) :: :ok | {:error, term()}
  def record_rebase_only(identifier, rebase_only?, opts \\ []) do
    change(identifier, opts, fn entry ->
      if rebase_only?, do: Map.put(entry, "rebase_only", true), else: Map.delete(entry, "rebase_only")
    end)
  end

  @doc "A legacy marker identifies its route only when the tracker has a single backend label."
  @spec legacy_fallback([String.t()], [String.t()]) :: String.t() | :ambiguous | nil
  def legacy_fallback(labels, known_backends) do
    names = Enum.map(labels, &String.downcase/1)

    case for("model:" <> backend <- Enum.uniq(names), backend in known_backends, do: backend) do
      [backend] -> backend
      [] -> nil
      _multiple -> :ambiguous
    end
  end

  @doc false
  @spec retirement_complete?(String.t(), keyword()) :: boolean()
  def retirement_complete?(prefix, opts) do
    read(retirement_key(prefix), opts) == {:ok, %{"complete" => true}}
  end

  @doc false
  @spec mark_retirement_complete(String.t(), keyword()) :: :ok | {:error, term()}
  def mark_retirement_complete(prefix, opts) do
    change(retirement_key(prefix), opts, fn _ -> %{"complete" => true} end)
  end

  defp retirement_key(prefix), do: "retired-reasons/" <> String.downcase(prefix)

  @doc "Seeds the local checkpoint before removing a retired label from GitHub."
  @spec import_legacy(String.t(), [String.t()], String.t() | false | nil, keyword()) :: :ok | {:error, term()}
  def import_legacy(identifier, reasons, backend, opts \\ []) do
    change(identifier, opts, fn entry ->
      entry = Map.put_new(entry, "reasons", reasons)
      if is_nil(backend), do: entry, else: Map.put_new(entry, "fallback", backend)
    end)
  end

  @doc "Projects current waits from local transition evidence and already-held tracker facts."
  @spec project(map(), String.t(), keyword()) :: map()
  def project(row, prefix, opts \\ []) do
    labels = List.wrap(row[:labels])

    evidence =
      case read(row[:identifier], opts) do
        {:ok, entry} -> (entry["reasons"] || []) ++ fallback_reason(entry["fallback"], labels)
        {:error, _} -> []
      end

    codes = Enum.uniq(ci_reasons(row, evidence) ++ local_reasons(row, evidence) ++ live_reasons(row))
    retired = Enum.map(suffixes(), &String.downcase("#{prefix}:#{&1}"))
    labels = Enum.reject(labels, &(String.downcase(to_string(&1)) in retired))
    display = Enum.map(codes, &"#{prefix}:#{&1}")
    Map.merge(row, %{labels: labels, reason_labels: display})
  end

  defp fallback_reason(backend, labels) when is_binary(backend),
    do: if("model:#{backend}" in labels, do: [@fallback], else: [])

  defp fallback_reason(_backend, _labels), do: []

  defp ci_reasons(row, evidence) do
    case row[:tracker_state] || row[:state] do
      state when state in ["ci-wait", :ci_wait] ->
        case row[:ci_result] do
          %{merge_queue_entry: entry} when is_map(entry) -> ["merge-queued"]
          %{merge_queue_entry: nil} -> []
          _ -> Enum.filter(evidence, &(&1 == "merge-queued"))
        end

      state when state in ["rework", :rework] ->
        Enum.filter(evidence, &(&1 == "ci-red"))

      _ ->
        []
    end
  end

  defp local_reasons(row, evidence) do
    if (row[:tracker_state] || row[:state]) in ["done", "cancelled", "canceled"] do
      []
    else
      evidence -- (@ci ++ ["blocked"] ++ stale_pause_reasons(row))
    end
  end

  # A live worker can report its resume before asynchronous ledger cleanup finishes.
  defp stale_pause_reasons(%{work_state: :working, pause_reason: nil}), do: @runtime_pauses
  defp stale_pause_reasons(_row), do: []

  defp live_reasons(row) do
    blockers = row[:blocked_by]
    dependency? = is_list(blockers) and Enum.any?(blockers, &open_blocker?/1)
    derived = Enum.map([row[:pause_reason], row[:waiting_reason]], &Labels.runtime_reason_modifier/1)
    Enum.reject([if(dependency?, do: "blocked") | derived], &is_nil/1)
  end

  defp open_blocker?(%{state: state}) when is_binary(state),
    do: not DispatchPolicy.terminal_issue_state?(state, DispatchPolicy.terminal_state_set())

  defp open_blocker?(_blocker), do: true

  defp read(identifier, opts) do
    with {:ok, path} <- path(identifier, opts), do: read_path(path)
  end

  defp read_path(path) do
    case JsonStore.read(path, %{}) do
      {:ok, %{} = entry} -> {:ok, entry}
      {:ok, _invalid} -> {:error, :invalid_ticket_reasons}
      {:error, _} = error -> error
    end
  end

  defp change(identifier, opts, fun) do
    with {:ok, path} <- path(identifier, opts) do
      :global.trans({{__MODULE__, path}, self()}, fn -> update_path(path, fun) end)
    end
  end

  defp update_path(path, fun) do
    with {:ok, previous} <- read_path(path) do
      next = fun.(previous)
      if next == previous, do: :ok, else: JsonStore.write(path, next, mode: 0o600)
    end
  end

  defp state_directory do
    if Project.Context.current(), do: Project.state_dir(), else: Paths.runtime_state_dir()
  end

  defp path(identifier, opts) when is_binary(identifier) and identifier != "" do
    with {:ok, directory} <- Keyword.get_lazy(opts, :directory, &state_directory/0) do
      key = Base.url_encode64(identifier, padding: false)
      {:ok, Path.join([directory, "ticket-reasons", key <> ".json"])}
    end
  end

  defp path(_identifier, _opts), do: {:error, :missing_ticket_identifier}
end
