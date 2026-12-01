defmodule Aiur.TicketLedger do
  @moduledoc """
  Classifies open-ticket snapshots by age for operator review.

  This is a pure projection: callers supply the snapshot, policy and clock so
  the CLI, daemon and tests share one definition of a stalled ticket.
  """

  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Instance.Roster
  alias Aiur.OpenTicketSource.Snapshot

  @default_limits_ms %{
    "agent:in-progress" => 21_600_000,
    "agent:error" => 3_600_000,
    "agent:human-review" => 21_600_000,
    "agent:ci-wait" => 3_600_000,
    "agent:rework" => 3_600_000,
    "agent:todo" => 86_400_000,
    "agent:merging" => 1_800_000
  }
  @state_names ~w(todo in-progress human-review ci-wait rework error merging)

  @type row :: %{ticket: map(), reason: atom(), age_ms: non_neg_integer(), limit_ms: pos_integer()}

  @spec default_limits() :: %{String.t() => pos_integer()}
  def default_limits, do: @default_limits_ms

  @spec owned_prefixes(keyword()) :: [String.t()]
  def owned_prefixes(opts \\ []) do
    own = Keyword.get(opts, :own_prefix, GitHubConfig.label_prefix())

    case Keyword.get(opts, :roster_fun, &Roster.list/0).() do
      {:ok, %{instances: instances}} ->
        [own | for(%{state: :live, tracker_label_prefix: prefix} <- instances, is_binary(prefix), do: prefix)] |> Enum.uniq()

      _ ->
        [own]
    end
  rescue
    _ -> [Keyword.get(opts, :own_prefix, "agent")]
  end

  @spec stalled(Snapshot.t(), keyword()) :: {:ok, [row()]} | {:error, term()}
  def stalled(snapshot, opts \\ [])

  def stalled(%Snapshot{status: :available, tickets: tickets}, opts) do
    now = Keyword.get(opts, :now, DateTime.utc_now())
    limits = Keyword.get(opts, :limits, @default_limits_ms)
    owned_prefixes = Keyword.get(opts, :owned_prefixes, owned_prefixes())

    {:ok,
     tickets
     |> Enum.flat_map(&classify(&1, now, limits, owned_prefixes))
     |> Enum.sort_by(&{-&1.age_ms, &1.ticket.identifier})}
  end

  def stalled(%Snapshot{status: status}, _opts), do: {:error, {:snapshot_not_available, status}}

  defp classify(ticket, now, limits, owned_prefixes) do
    {prefix, state} = state_label(ticket, owned_prefixes)
    state_key = if prefix && state, do: "#{prefix}:#{state}"
    observed = Map.get(ticket, :updated_at) || Map.get(ticket, :created_at)

    if is_binary(prefix) and is_binary(state) and prefix not in owned_prefixes do
      orphan_row(ticket, observed, now, prefix, state, List.first(owned_prefixes))
    else
      age_row(ticket, state_key, observed, now, limits)
    end
  end

  defp age_row(ticket, state_key, %DateTime{} = observed, now, limits) do
    limit = Map.get(limits, state_key)
    age_ms = DateTime.diff(now, observed, :millisecond)

    if is_integer(limit) and limit > 0 and age_ms > limit do
      reason = if state_key == "agent:todo" and Map.get(ticket, :blocked_by, []) != [], do: :blocker, else: reason(state_key)
      [%{ticket: ticket, reason: reason, age_ms: age_ms, limit_ms: limit}]
    else
      []
    end
  end

  defp age_row(_ticket, _state_key, _observed, _now, _limits), do: []

  defp orphan_row(ticket, %DateTime{} = observed, now, prefix, state, replacement_prefix) do
    [
      %{
        ticket: ticket,
        reason: :orphaned_prefix,
        age_ms: max(DateTime.diff(now, observed, :millisecond), 0),
        limit_ms: 0,
        orphaned_label: "#{prefix}:#{state}",
        suggested_label: "#{replacement_prefix}:#{state}"
      }
    ]
  end

  defp orphan_row(_ticket, _observed, _now, _prefix, _state, _replacement_prefix), do: []

  defp state_label(ticket, owned_prefixes) do
    labels = Map.get(ticket, :labels, [])

    candidates =
      Enum.flat_map(labels, fn
        label when is_binary(label) ->
          case String.split(label, ":", parts: 2) do
            [prefix, state] when state in @state_names -> [{prefix, state}]
            _ -> []
          end

        _ ->
          []
      end)

    Enum.find(candidates, &(elem(&1, 0) in owned_prefixes)) || List.first(candidates)
  end

  defp reason("agent:error"), do: :error
  defp reason("agent:human-review"), do: :human_review
  defp reason("agent:ci-wait"), do: :ci_wait
  defp reason("agent:rework"), do: :rework
  defp reason("agent:todo"), do: :todo_idle
  defp reason("agent:in-progress"), do: :in_progress_idle
  defp reason("agent:merging"), do: :merging
  defp reason(_), do: :unknown
end
