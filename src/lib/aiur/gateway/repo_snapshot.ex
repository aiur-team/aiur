defmodule Aiur.Gateway.RepoSnapshot do
  @moduledoc "Builds a gateway's own read-only snapshot from daemon projections."

  alias Aiur.{AlertFeed, BuildQueue, Commands, Project}
  alias Aiur.Gateway.{FleetShares, Identity}
  alias Aiur.GitHub.{BudgetLedger, OpenIssueSnapshot}
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Orchestrator.SnapshotStore
  alias Aiur.Ownership.View
  alias Aiur.Project.{Context, Supervisors}
  alias Aiur.StartTrigger.ProgressStore

  @contract "aiur.gateway.snapshot"
  @ticket_fields ~w(identifier title url state work_state activity_stage progress last_codex_timestamp agent_family)a
  @open_issue_max_age_ms 10 * 60_000

  @spec build() :: map()
  def build do
    Map.merge(Identity.current(), %{
      contract: @contract,
      version: 1,
      projects: projects(),
      commands: commands(),
      budget: BudgetLedger.snapshot() |> Map.take([:available?, :admission_count, :billable, :free])
    })
  end

  defp projects do
    if Process.whereis(Supervisors) do
      Aiur.TaskSupervisor
      |> Task.Supervisor.async_stream_nolink(Supervisors.which_projects(), &project/1, max_concurrency: 8, timeout: 2_500, on_timeout: :kill_task, zip_input_on_exit: true)
      |> Enum.map(fn
        {:ok, row} -> row
        {:exit, {%{repo: repo}, _}} -> %{repo: repo, freshness: "unavailable"}
      end)
    else
      case GitHubConfig.repo() do
        repo when is_binary(repo) -> [Context.with_project(nil, fn -> read_project(repo) end)]
        _ -> []
      end
    end
  end

  defp project(%{repo: repo, id: id, state: :running}) do
    case Project.Registry.project(id) do
      %Project{} = project -> Context.with_project(project, fn -> read_project(repo) end)
      nil -> %{repo: repo, freshness: "unavailable"}
    end
  end

  defp project(%{repo: repo}), do: %{repo: repo, freshness: "unavailable"}

  @doc false
  @spec read_project(String.t()) :: map()
  def read_project(repo) do
    case SnapshotStore.read(Project.whereis(Aiur.Orchestrator), 1_500) do
      {freshness, snapshot, metadata} when freshness in [:current, :stale] ->
        {tracked, tracked_freshness} = tracked_tickets(repo)

        %{
          repo: repo,
          # Idle tickets come from open-issue data; without it the list is partial, never current.
          freshness: if(tracked_freshness == :unavailable, do: :stale, else: freshness),
          observed_at: metadata.observed_at,
          tickets: ticket_rows(repo, snapshot, tracked),
          initiative_usage: FleetShares.local_usage(),
          queue: Map.take(BuildQueue.show(), [:status, :queues, :order]),
          alerts: AlertFeed.list() |> Enum.take(-100) |> Enum.map(&Map.take(&1, ~w(timestamp issue name severity message needs_attention)))
        }

      _ ->
        %{repo: repo, freshness: "unavailable"}
    end
  end

  defp ticket_rows(repo, snapshot, tracked) do
    runtime =
      for section <- [:running, :retrying, :idle],
          row <- Map.get(snapshot, section, []),
          is_binary(row[:identifier]),
          do: Map.put(row, :activity, section)

    (runtime ++ tracked)
    |> Enum.uniq_by(& &1.identifier)
    |> Enum.map(fn row ->
      row
      |> Map.take(@ticket_fields)
      |> Map.put(:activity, row[:activity])
      |> Map.put(:ownership, ownership(repo, row))
      |> Map.put(:pr, pull_request(repo, row.identifier))
    end)
  end

  defp tracked_tickets(repo) do
    with [owner, name] <- String.split(repo, "/", parts: 2),
         {:ok, rows, _observed_at} <- OpenIssueSnapshot.fetch_issue_rows(owner, name, @open_issue_max_age_ms) do
      {for(%{identifier: id} = row <- rows, is_binary(id), do: Map.put(row, :activity, :idle)), :available}
    else
      _ -> {[], :unavailable}
    end
  end

  defp ownership(repo, row) do
    prefix =
      case Aiur.Bounded.github_issue_reference(row[:url]) do
        {:ok, %{kind: "pull"}} -> "pr-"
        _ -> ""
      end

    key = "#{repo}##{prefix}#{row.identifier}"

    case View.evidence(key) do
      {epoch, {:owner, %{gateway_id: id}}} -> %{epoch: epoch, gateway_id: id}
      {epoch, :released} -> %{epoch: epoch, gateway_id: nil}
      _ -> nil
    end
  end

  defp pull_request(repo, identifier) do
    fact = ProgressStore.lookup(identifier)

    if ProgressStore.open_pr?(fact) and same_repo?(repo, fact[:repo]) do
      %{number: fact.pr_number, stage: fact.stage, url: "https://github.com/#{repo}/pull/#{fact.pr_number}"}
    end
  end

  defp same_repo?(_repo, nil), do: is_nil(Context.current_id())
  defp same_repo?(repo, other), do: String.downcase(repo) == String.downcase(other)

  defp commands do
    {:ok, page} = Commands.query_list(%{"limit" => "100"})

    %{
      entries: Enum.map(page.decisions, &command/1),
      health: page.health.status,
      more: not is_nil(page.pagination.next_cursor)
    }
  end

  defp command(decision) do
    decision
    |> Map.take([:decision_id, :kind, :decision_status, :created_at])
    |> Map.put(:repo, command_repo(decision.ticket))
    |> Map.put(:ticket, decision.ticket && decision.ticket[:identifier])
    |> Map.put(:summary, decision.context[:short_summary])
  end

  defp command_repo(ticket) do
    case Commands.decision_ticket_key(ticket) do
      {:github, owner, repo, _number} -> "#{owner}/#{repo}"
      _ -> nil
    end
  end
end
