defmodule Aiur.GitHub.Issues.Normalize do
  @moduledoc false

  alias Aiur.{GitHub, Issue}
  alias Aiur.GitHub.{Access, BoundedBlockedBy, DependenciesApi, IssuePayload}
  alias Aiur.Orchestrator.DispatchPolicy

  @spec context(String.t(), String.t(), String.t()) :: IssuePayload.context()
  def context(owner, repo, prefix) do
    %{
      owner: owner,
      repo: repo,
      prefix: prefix,
      configured_repo: GitHub.Config.configured_repo(),
      resolve_state_labels: &DispatchPolicy.resolve_state_labels/1
    }
  end

  @spec normalize_issue_page([map()], String.t(), String.t(), String.t(), term()) :: [Issue.t()]
  def normalize_issue_page(body, owner, repo, prefix, dispatch_revision) do
    IssuePayload.normalize_issue_page(body, context(owner, repo, prefix), dispatch_revision)
  end

  @spec normalize_issue(map(), String.t(), String.t(), String.t(), term()) :: Issue.t()
  def normalize_issue(body, owner, repo, prefix, dispatch_revision \\ nil) do
    IssuePayload.normalize_issue(body, context(owner, repo, prefix), dispatch_revision)
  end

  @spec extract_state(map(), [String.t()], String.t()) :: String.t() | nil
  def extract_state(body, labels, prefix), do: IssuePayload.extract_state(body, labels, prefix, &DispatchPolicy.resolve_state_labels/1)

  @spec extract_state_labels([String.t()], String.t()) :: [String.t()]
  defdelegate extract_state_labels(label_names, prefix), to: IssuePayload

  @spec extract_priority([String.t()]) :: integer() | nil
  defdelegate extract_priority(label_names), to: IssuePayload

  @spec parse_priority_label(String.t()) :: integer() | nil
  defdelegate parse_priority_label(name), to: IssuePayload

  @spec parse_priority_int(String.t()) :: integer() | nil
  defdelegate parse_priority_int(n), to: IssuePayload

  @spec parse_datetime(String.t() | nil) :: DateTime.t() | nil
  defdelegate parse_datetime(raw), to: IssuePayload

  @spec hydrate_blocked_by(Issue.t()) :: {:ok, Issue.t()} | {:error, term()}
  def hydrate_blocked_by(%Issue{} = issue) do
    # The dispatch gate must never be served a blocked-by list the store holds
    # that has silently gone stale — a blocker added on GitHub's side without
    # Aiur's own write or a webhook delivery must still hold dispatch, and a
    # blocker that has since closed must stop holding it (#2326). The held
    # body's embedded blocker states cannot be trusted and a conditional read
    # cannot refresh them (#2550, #2552), but re-reading the list on every pass
    # cost two thirds of a daemon's core budget (#2714). So the gate reads the
    # edges and the blocker states separately, each within a stated bound: see
    # `Aiur.GitHub.BoundedBlockedBy`.
    hydrate_blocked_by(issue, revalidate: :bounded)
  end

  @spec hydrate_blocked_by(Issue.t(), keyword()) :: {:ok, Issue.t()} | {:error, term()}
  def hydrate_blocked_by(%Issue{blocked_by: blockers} = issue, _opts) when blockers != [] do
    {:ok, issue}
  end

  def hydrate_blocked_by(%Issue{id: id} = issue, opts) when is_binary(id) and id != "" do
    fetch_and_hydrate_blocked_by(issue, opts)
  end

  def hydrate_blocked_by(%Issue{} = issue, _opts), do: {:ok, issue}

  defp fetch_and_hydrate_blocked_by(%Issue{id: id} = issue, opts) do
    case Access.cycle_fetch({:blocked_by, id, opts[:record_max_age_ms], opts[:revalidate]}, fn -> fetch_blocked_by(id, opts) end) do
      {:ok, blockers} when is_list(blockers) ->
        {:ok,
         %{
           issue
           | blocked_by: normalize_blockers(blockers, GitHub.Config.label_prefix()),
             is_blocked: Enum.any?(blockers, &(!match?(%{"state" => "closed"}, &1)))
         }}

      {:error, _reason} = error ->
        error

      other ->
        {:error, {:unexpected, other}}
    end
  end

  defp fetch_blocked_by(id, opts) do
    case Keyword.get(opts, :revalidate) do
      mode when mode in [:bounded, :cached] -> BoundedBlockedBy.fetch(id, opts |> Keyword.delete(:revalidate) |> Keyword.put(:cache_only, mode == :cached))
      _other -> DependenciesApi.fetch_blocked_by(id, opts)
    end
  end

  # Reduces GitHub's native dependency issue objects to the same `blocked_by`
  # shape Linear's normalize_issue produces (`%{id, identifier, state, url}`)
  # so the dispatch gate (`DispatchPolicy.issue_held_by_dependency?`)
  # and the blocker event machinery consume them unchanged. Blocker state comes
  # from the same source as the issue itself: `agent:*` labels, with a raw
  # `state: "closed"` resolving to the terminal "Closed". A blocker with no
  # derivable state keeps `state: nil`, which the gate treats as non-terminal
  # (blocking) — fail-closed on incomplete payloads.
  defp normalize_blockers([], _prefix), do: []

  defp normalize_blockers(blockers, prefix) when is_list(blockers) do
    repo =
      case Access.parse_repo() do
        {:ok, {owner, repo}} -> String.downcase("#{owner}/#{repo}")
        _ -> nil
      end

    Enum.map(blockers, &normalize_blocker(&1, prefix, repo))
  end

  defp normalize_blocker(blocker, prefix, local_repo) when is_map(blocker) do
    number = Map.get(blocker, "number")
    labels = Map.get(blocker, "labels") || []
    label_names = Enum.map(labels, &(&1["name"] || ""))

    {owner, repo} = BoundedBlockedBy.blocker_repository(blocker, nil, nil)
    repository = if owner && repo, do: String.downcase("#{owner}/#{repo}"), else: local_repo
    cross_repo? = is_binary(repository) and is_binary(local_repo) and repository != local_repo

    edge = %{
      id: to_string(number),
      identifier: to_string(number),
      state: extract_state(blocker, label_names, prefix),
      url: Map.get(blocker, "html_url"),
      observed_at_ms: System.system_time(:millisecond)
    }

    edge = if "needs-triage" in label_names, do: Map.put(edge, :labels, ["needs-triage"]), else: edge

    if cross_repo? do
      Map.merge(edge, %{repository: repository, cross_repo?: true})
    else
      edge
    end
  end

  defp normalize_blocker(_blocker, _prefix, _repo), do: %{id: "", identifier: "", state: nil, url: nil}
end
