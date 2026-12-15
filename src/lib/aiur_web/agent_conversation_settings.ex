defmodule AiurWeb.AgentConversationSettings do
  @moduledoc "Connects authenticated conversation settings to the worker routing and turn store."

  alias Aiur.{CodingAgent, Issue, JsonStore, ModelCatalog, Orchestrator, Tracker}
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Protocol.NodeJSON
  alias Aiur.Tracker.ConversationReceipts

  @id ~r/\A[A-Za-z0-9._:-]{1,128}\z/

  @spec lookup(String.t(), keyword()) :: {:ok, map()} | {:error, atom()}
  def lookup(id, opts) when is_binary(id) do
    with true <- Regex.match?(@id, id),
         {:ok, {owner, repo}} <- Keyword.get(opts, :repository, &GitHubConfig.configured_repo/0).(),
         {:ok, records} <- read_receipts(id, owner, repo, opts) do
      case records do
        [receipt] -> {:ok, receipt}
        _ -> {:error, :not_found}
      end
    else
      false -> {:error, :not_found}
      _ -> {:error, :unavailable}
    end
  end

  defp read_receipts(id, owner, repo, opts) do
    Enum.reduce_while(["agent-conversation", "held-conversation"], {:ok, []}, fn kind, {:ok, acc} ->
      case read_receipt(kind, owner, repo, id, opts) do
        {:ok, nil} -> {:cont, {:ok, acc}}
        {:ok, receipt} -> {:cont, {:ok, [receipt | acc]}}
        {:error, reason} -> {:halt, {:error, reason}}
      end
    end)
  end

  defp read_receipt(kind, owner, repo, id, opts) do
    marker = "<!-- aiur:#{kind}:#{owner}/#{repo}:#{id} -->"

    with {:ok, path} <- ConversationReceipts.path(marker, opts),
         {:ok, receipt} <- JsonStore.read(path) do
      case receipt do
        nil -> {:ok, nil}
        %{"ticket" => ticket, "url" => url} when is_binary(ticket) and is_binary(url) -> {:ok, Map.put(receipt, "marker", marker)}
        _ -> {:error, :invalid_receipt}
      end
    else
      _ -> {:error, :unavailable}
    end
  end

  @spec authorize(Plug.Conn.t(), String.t(), map()) :: :ok | {:error, :not_found}
  def authorize(conn, id, _receipt) do
    if conn.assigns[:conversation_settings_grant] == id, do: :ok, else: {:error, :not_found}
  end

  @spec read(map(), keyword()) :: {:ok, map()} | {:error, term()}
  def read(receipt, opts) do
    with {:ok, issue} <- issue(receipt, opts),
         {:ok, runtime} <- Keyword.get(opts, :runtime, &runtime/1).(receipt["ticket"]),
         {:ok, issue, route} <- route(issue, runtime, opts),
         {:ok, saved} <- CodingAgent.conversation_effort(receipt["ticket"]),
         {:ok, catalog} <- catalog(route, Keyword.put(opts, :fresh, cleared?(saved))) do
      sources = CodingAgent.routing_sources(issue)
      route = effective_defaults(route, catalog, saved, sources)

      policy(%{
        operation: "read",
        route: route,
        sources: sources,
        saved: saved,
        allowed: catalog.efforts,
        backendEfforts: CodingAgent.efforts(route.backend),
        support: catalog.support
      })
    end
  end

  @spec write(map(), term(), keyword()) :: :ok | {:error, term()}
  def write(receipt, nil, _opts), do: CodingAgent.clear_conversation_effort(receipt["ticket"])

  def write(receipt, effort, opts) when is_binary(effort) do
    with {:ok, issue} <- issue(receipt, opts),
         {:ok, runtime} <- Keyword.get(opts, :runtime, &runtime/1).(receipt["ticket"]),
         {:ok, issue, route} <- route(issue, runtime, opts),
         {:ok, saved} <- CodingAgent.conversation_effort(receipt["ticket"]),
         {:ok, catalog} <- catalog(route, Keyword.put(opts, :fresh, cleared?(saved))),
         {:ok, %{"accepted" => true}} <- policy(%{operation: "validate", effort: effort, allowed: catalog.efforts}) do
      route = effective_defaults(route, catalog, saved, CodingAgent.routing_sources(issue))
      CodingAgent.put_conversation_effort(receipt["ticket"], route.backend, route.model, effort)
    else
      {:ok, %{"accepted" => false}} -> {:error, :invalid_effort}
      {:error, reason} -> {:error, reason}
    end
  end

  def write(_receipt, _effort, _opts), do: {:error, :invalid_effort}

  defp issue(receipt, opts) do
    fetch = Keyword.get(opts, :fetch_issue, fn id -> Tracker.fetch_issue_states_by_ids([id]) end)

    with {:ok, [%Issue{} = issue]} <- fetch.(receipt["ticket"]),
         true <- issue.id == receipt["ticket"] and issue.url == receipt["url"] and is_binary(issue.description) and String.starts_with?(issue.description, receipt["marker"]) do
      {:ok, issue}
    else
      _ -> {:error, :unavailable}
    end
  end

  defp runtime(ticket) do
    case Orchestrator.dashboard_snapshot() do
      {:current, snapshot, _freshness} -> {:ok, Enum.find(snapshot.running, &(&1.identifier == ticket))}
      _ -> {:error, :unavailable}
    end
  end

  defp route(issue, nil, opts) do
    select = Keyword.get(opts, :select, fn candidate -> CodingAgent.select_for_dispatch(candidate, preview?: true) end)

    case select.(issue) do
      {:ok, issue} ->
        route = CodingAgent.session_route(issue) |> Map.put(:account, issue.selected_account) |> Map.put(:workspace, existing_workspace(issue))
        {:ok, issue, route}

      _ ->
        {:error, :unavailable}
    end
  end

  defp route(issue, %{backend: backend} = runtime, _opts) when is_binary(backend) do
    resolved = CodingAgent.session_route(issue)
    session = %{model: runtime[:requested_model] || runtime[:resolved_model], effort: runtime[:launch_effort], routed_launch_effort: runtime[:routed_launch_effort]}
    model = if backend == "codex", do: CodingAgent.conversation_turn_model(session, issue), else: session.model
    effort = if backend == "codex", do: CodingAgent.conversation_turn_routed_effort(session, issue), else: session.effort

    route =
      Map.merge(resolved, %{
        backend: backend,
        model: model,
        effort: effort,
        routed_launch_effort: session.routed_launch_effort,
        account: runtime[:account],
        worker_host: runtime[:worker_host],
        workspace: runtime[:workspace_path]
      })

    {:ok, issue, route}
  end

  defp route(_issue, _runtime, _opts), do: {:error, :unavailable}

  defp existing_workspace(issue) do
    alias Aiur.Workspace.Layout

    with id when is_binary(id) <- issue.identifier,
         {:ok, path} <- Layout.workspace_path_for_issue(Layout.safe_identifier(id), nil),
         true <- File.dir?(path) do
      path
    else
      _ -> nil
    end
  end

  defp catalog(%{backend: backend, model: model} = route, opts) when backend in ["codex", "muse"] do
    discover =
      Keyword.get(opts, :catalog, fn backend, selected -> ModelCatalog.effort_info(backend, selected, [fresh: opts[:fresh]] ++ Map.to_list(Map.take(route, [:account, :worker_host, :workspace]))) end)

    with {:ok, info} <- discover.(backend, model) do
      {:ok, Map.put(info, :support, "available")}
    end
  end

  defp catalog(%{backend: backend, model: model}, _opts) do
    support = if CodingAgent.efforts(backend) == [], do: "unsupported", else: "unavailable"
    {:ok, %{model: model, default_effort: nil, efforts: [], support: support}}
  end

  defp effective_defaults(route, catalog, saved, sources) do
    route = %{route | model: route.model || catalog.model}

    effort =
      if restore_default?(saved, route, sources), do: route[:routed_launch_effort] || catalog.default_effort, else: route.effort || catalog.default_effort

    %{route | effort: effort}
  end

  defp restore_default?(saved, route, sources) do
    changed = is_map(saved) and (saved["backend"] != route.backend or saved["model"] != route.model)
    (cleared?(saved) or changed) and route.backend == "codex" and sources.effort == "default"
  end

  defp cleared?(saved), do: is_map(saved) and is_nil(saved["effort"])

  defp policy(input) do
    result = ModelCatalog.with_effort_limit(fn -> NodeJSON.call("conversation_settings/policy.mts", input) end)

    case result do
      {:ok, %{"error" => "route_changed"}} -> {:error, :route_changed}
      {:ok, %{"error" => "invalid_routed_effort"}} -> {:error, :invalid_routed_effort}
      {:ok, %{"error" => "default_effort_unavailable"}} -> {:error, :unavailable}
      result -> result
    end
  end
end
