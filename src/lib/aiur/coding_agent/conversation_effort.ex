defmodule Aiur.CodingAgent.ConversationEffort do
  @moduledoc "Durable per-conversation effort settings, scoped to the project and ticket."

  alias Aiur.{Issue, JsonStore, Project}

  defmodule Error do
    @moduledoc false
    defexception [:reason]

    @impl true
    def message(error), do: "Conversation effort is unavailable: #{inspect(error.reason)}"
  end

  @spec get(String.t()) :: {:ok, map() | nil} | {:error, term()}
  def get(identifier) when is_binary(identifier) do
    with {:ok, path} <- path(identifier),
         {:ok, record} <- JsonStore.read(path) do
      case record do
        nil -> {:ok, nil}
        %{"effort" => nil} -> {:ok, record}
        %{"backend" => backend, "model" => model, "effort" => effort} when is_binary(backend) and (is_binary(model) or is_nil(model)) and is_binary(effort) -> {:ok, record}
        _invalid -> {:error, :invalid_conversation_effort}
      end
    end
  end

  @spec put(String.t(), String.t(), String.t() | nil, String.t() | nil) :: :ok | {:error, term()}
  def put(identifier, backend, model, effort)
      when is_binary(identifier) and is_binary(backend) and (is_binary(model) or is_nil(model)) and (is_binary(effort) or is_nil(effort)) do
    with {:ok, path} <- path(identifier) do
      :global.trans(
        {{__MODULE__, path}, self()},
        fn ->
          JsonStore.write(path, %{backend: backend, model: model, effort: effort}, mode: 0o600)
        end,
        [node()]
      )
    end
  end

  @doc "Clear the override and require a fresh default for sticky threads."
  @spec clear(String.t()) :: :ok | {:error, term()}
  def clear(identifier) do
    with {:ok, path} <- path(identifier) do
      :global.trans(
        {{__MODULE__, path}, self()},
        fn -> clear_record(path) end,
        [node()]
      )
    end
  end

  defp clear_record(path) do
    case JsonStore.read(path) do
      {:ok, nil} -> :ok
      {:ok, %{} = record} -> JsonStore.write(path, Map.put(record, "effort", nil), mode: 0o600)
      _ -> {:error, :invalid_conversation_effort}
    end
  end

  @doc "Resolves a conversation override for the exact route at a turn boundary."
  @spec resolve!(Issue.t(), String.t(), String.t() | nil, String.t() | nil, keyword()) :: String.t() | nil
  def resolve!(%Issue{} = issue, backend, model, routed, opts \\ []) do
    if managed?(issue) do
      case get(issue.identifier) do
        {:ok, nil} -> routed
        {:ok, %{"effort" => nil}} -> restore!(backend, model, routed, opts)
        {:ok, %{"backend" => ^backend, "model" => ^model, "effort" => effort}} -> effort
        {:ok, %{"effort" => effort}} -> revalidate!(backend, model, effort, opts)
        {:error, reason} -> raise Error, reason: reason
      end
    else
      routed
    end
  end

  defp revalidate!(backend, model, effort, opts) do
    case Aiur.ModelCatalog.effort_info(backend, model, opts) do
      {:ok, %{efforts: efforts}} -> if effort in efforts, do: effort, else: raise(Error, reason: :unsupported_effort)
      {:error, reason} -> raise Error, reason: reason
    end
  end

  defp restore!("codex", model, nil, opts) do
    case Aiur.ModelCatalog.effort_info("codex", model, Keyword.put(opts, :fresh, true)) do
      {:ok, %{default_effort: effort, efforts: efforts}} when is_binary(effort) ->
        if effort in efforts, do: effort, else: raise(Error, reason: :unsupported_effort)

      {:error, reason} ->
        raise Error, reason: reason

      _ ->
        raise Error, reason: :default_effort_unavailable
    end
  end

  defp restore!(_backend, _model, routed, _opts), do: routed

  @doc "Refresh managed conversation routing before delivering queued input."
  @spec refresh_issue(term(), (list() -> term())) :: {:ok, term()} | {:error, atom()}
  def refresh_issue(%Issue{id: id} = issue, fetch) when is_binary(id) do
    if managed?(issue) do
      refresh_managed(issue, id, fetch)
    else
      {:ok, issue}
    end
  end

  def refresh_issue(issue, _fetch), do: {:ok, issue}

  defp refresh_managed(issue, id, fetch) do
    with {:ok, [%Issue{id: ^id} = fresh]} <- fetch.([id]),
         true <- managed?(fresh) and marker(fresh) == marker(issue) do
      {:ok, %{fresh | optimistic_start: issue.optimistic_start, expedite_work: issue.expedite_work, continuation_head_ref: issue.continuation_head_ref}}
    else
      _ -> {:error, :issue_unavailable}
    end
  end

  defp managed?(%Issue{description: body}) when is_binary(body) do
    String.starts_with?(body, "<!-- aiur:agent-conversation:") or String.starts_with?(body, "<!-- aiur:held-conversation:")
  end

  defp managed?(_issue), do: false

  defp marker(%Issue{description: description}), do: description |> String.split("\n", parts: 2) |> hd()

  defp path(identifier) do
    with {:ok, root} <- Project.state_dir() do
      key = :crypto.hash(:sha256, identifier) |> Base.encode16(case: :lower)
      {:ok, Path.join([root, "agent-conversation-efforts", key <> ".json"])}
    end
  end
end
