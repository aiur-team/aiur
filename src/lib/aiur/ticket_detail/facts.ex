defmodule Aiur.TicketDetail.Facts do
  @moduledoc """
  Gathers what Aiur already holds about one ticket for the TypeScript
  projection: tracker issue, ticket detail and history snapshots, merged PRs,
  Commands, the agent workpad and the cached PR body. Agent transcripts and
  logs are deliberately not read.
  """

  alias Aiur.{BuildOrder, Commands, GitHub, RecentMergeStore, TrackerIdentity, Workspace}
  alias Aiur.GitHub.Issues.RawIssue
  alias Aiur.TicketDetail.{Live, Workpad}

  @spec gather(String.t()) :: {:ok, map(), TrackerIdentity.t()} | {:error, atom()}
  def gather(identifier) do
    with {:ok, number} <- ticket_number(identifier),
         {:ok, repository} <- BuildOrder.TicketDetail.configured_repository([]),
         {:ok, raw} <- issue(number, repository),
         {:ok, identity} <- TrackerIdentity.from_github(raw, repository, repository),
         {:ok, %{detail: %BuildOrder.TicketDetail.Snapshot{} = snapshot}} <- BuildOrder.TicketDetailCoordinator.request(identity),
         {:ok, history} <- BuildOrder.TicketHistoryProvider.request(identity) do
      {:ok, facts(identity, raw, snapshot, history), identity}
    else
      {:error, :invalid_identifier} -> {:error, :invalid_identifier}
      {:error, {:github, :http, %{status: 404}}} -> {:error, :not_found}
      {:ok, %{failure: %{kind: :not_found}}} -> {:error, :not_found}
      {:error, %{kind: :not_found}} -> {:error, :not_found}
      _unavailable -> {:error, :unavailable}
    end
  end

  @doc "Subscribes the caller to every change that can move the projection."
  @spec subscribe(String.t(), TrackerIdentity.t() | nil) :: :ok
  def subscribe(identifier, identity) do
    Aiur.AgentPubSub.subscribe_agent(identifier)
    Aiur.AgentPubSub.subscribe_status()
    Aiur.DecisionPubSub.subscribe()
    if identity, do: Enum.each([BuildOrder.TicketHistoryProvider, BuildOrder.TicketDetailCoordinator], &safe_subscribe(&1, identity))
    :ok
  end

  @doc """
  Whether a subscribed message is about this ticket. The status and Decisions
  topics are fleet-wide, so a change elsewhere must not cost a re-read.
  """
  @spec relevant?(term(), String.t()) :: boolean()
  def relevant?({:status_changed, %{identifier: identifier}}, identifier), do: true
  def relevant?({:turn_event, identifier, _tag, _payload}, identifier), do: true
  def relevant?({:aiur_turn_done, identifier, _turn, _reason}, identifier), do: true
  # These arrive only on this ticket's own agent topic.
  def relevant?({tag, _event}, _identifier) when tag in [:transcript_event, :alert, :control_lifecycle], do: true
  def relevant?({tag, _snapshot}, _identifier) when tag in [:ticket_history_updated, :ticket_detail_updated, :ticket_history_reset, :ticket_detail_coordinator_reset], do: true
  def relevant?({:decision_changed, decision_id, _version}, identifier), do: decision_ticket(decision_id) == identifier
  def relevant?(_message, _identifier), do: false

  @doc "The ticket's workspace directory, when it still exists."
  @spec workspace(String.t()) :: String.t() | nil
  def workspace(identifier) do
    case Workspace.Layout.workspace_path_for_issue(identifier, nil) do
      {:ok, path} -> if File.dir?(path), do: path
      _missing -> nil
    end
  end

  defp facts(identity, raw, snapshot, history) do
    identifier = identity.identifier
    current = get_in(snapshot.destinations, [Access.key(:primary_pull_request)])

    %{
      "identifier" => identifier,
      "title" => snapshot.title,
      "url" => snapshot.url,
      "state" => raw["state"],
      "labels" => Enum.map(raw["labels"] || [], &Map.get(&1, "name", "")),
      "history" => history(history),
      "current_pr" => current_pr(current),
      "pr_body" => pr_body(identity, current),
      "merges" => merges(identity),
      "commands" => commands(identifier),
      "workpad" => Workpad.latest(identity),
      "workspace" => workspace(identifier),
      "live" => Live.read(identifier)
    }
  end

  defp history(history) do
    %{
      "entries" => Enum.map(history.entries, &entry/1),
      "status_label" => history.status_label,
      "observed_at" => iso(history.observed_at),
      "stale" => history.freshness == :stale
    }
  end

  defp entry(entry) do
    detail = entry.details |> Map.take([:stage, :transition, :severity]) |> Map.new(fn {k, v} -> {k, if(is_atom(v), do: Atom.to_string(v), else: v)} end)
    %{"at" => iso(entry.occurred_at || entry.observed_at), "kind" => Atom.to_string(entry.kind), "label" => entry.label, "detail" => detail}
  end

  defp current_pr(%{number: number, url: url, state: state} = pr), do: %{"number" => number, "url" => url, "state" => Atom.to_string(state), "draft" => Map.get(pr, :draft?, false)}
  defp current_pr(_none), do: nil

  defp pr_body(%{owner: owner, repository: repository}, %{number: number}) do
    case GitHub.Access.fetch_resource(GitHub.Access.key_for_repo(:pull_request, "#{owner}/#{repository}", number)) do
      {:ok, %{data: %{"body" => body}}} when is_binary(body) -> body
      _unavailable -> nil
    end
  end

  defp pr_body(_identity, _current), do: nil

  defp merges(identity) do
    repository = String.downcase("#{identity.owner}/#{identity.repository}")
    id = identity.identifier

    RecentMergeStore.list()
    |> Enum.filter(&(String.downcase(&1.repository) == repository and (&1.ticket_id == id or id in &1.closing_issue_ids or id in &1.reconciled_ticket_ids)))
    |> Enum.sort_by(&DateTime.to_unix(&1.merged_at))
    |> Enum.map(&merge/1)
  catch
    :exit, _reason -> []
  end

  defp merge(merge) do
    %{
      "number" => merge.number,
      "url" => merge.url,
      "head_ref" => merge.head_ref,
      "head_sha" => merge.head_sha,
      "merged_at" => iso(merge.merged_at),
      "merge_commit_sha" => merge.merge_commit_sha,
      "changed_paths" => changed_paths(merge.number)
    }
  end

  defp changed_paths(number) do
    case GitHub.PullRequests.fetch_pull_request_changed_paths(number) do
      {:ok, paths} -> paths
      _unavailable -> []
    end
  end

  defp commands(identifier) do
    scope = Commands.Scope.for_tickets("ticket-detail", [identifier], DateTime.add(DateTime.utc_now(), 300, :second))

    case Commands.HostApi.list(scope, %{"limit" => "100"}) do
      {:ok, %{"commands" => commands}} -> commands
      _unavailable -> []
    end
  catch
    :exit, _reason -> []
  end

  # A held issue body of any age answers; webhooks and pollers keep it current.
  # Only a cold store spends a request.
  defp issue(number, {owner, repo} = repository) do
    case GitHub.Access.fetch_resource(GitHub.Access.key(:issue, owner, repo, Integer.to_string(number))) do
      {:ok, %{data: raw}} when is_map(raw) ->
        {:ok, raw}

      _cold ->
        with {:ok, raw, _cost} <- RawIssue.fetch_issue_raw_conditional(number, repository: repository), do: {:ok, raw}
    end
  end

  defp decision_ticket(decision_id) do
    case Aiur.DecisionStore.get(decision_id) do
      {:ok, %{ticket: %{identifier: identifier}}} -> identifier
      _missing -> nil
    end
  catch
    :exit, _reason -> nil
  end

  defp safe_subscribe(provider, identity) do
    provider.subscribe(identity)
  catch
    :exit, _reason -> :ok
  end

  defp ticket_number(identifier) when is_binary(identifier), do: if(Regex.match?(~r/\A[1-9][0-9]{0,9}\z/, identifier), do: {:ok, String.to_integer(identifier)}, else: {:error, :invalid_identifier})
  defp ticket_number(_identifier), do: {:error, :invalid_identifier}
  defp iso(%DateTime{} = date), do: DateTime.to_iso8601(date)
  defp iso(_date), do: nil
end
