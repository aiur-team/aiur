defmodule Aiur.TicketLedger do
  @moduledoc """
  Classifies open-ticket snapshots by age for operator review.

  This is a pure projection: callers supply the snapshot, policy and clock so
  the CLI, daemon and tests share one definition of a stalled ticket.
  """

  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Instance.Roster
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger.Engine

  @default_limits_ms %{
    "agent:in-progress" => 21_600_000,
    "agent:error" => 3_600_000,
    "agent:human-review" => 21_600_000,
    "agent:ci-wait" => 3_600_000,
    "agent:rework" => 3_600_000,
    "agent:todo" => 86_400_000,
    "agent:merging" => 1_800_000
  }

  @type row :: %{
          ticket: map(),
          reason: atom(),
          age_ms: non_neg_integer(),
          limit_ms: pos_integer()
        }

  @spec default_limits() :: %{String.t() => pos_integer()}
  def default_limits, do: @default_limits_ms

  @spec owned_prefixes(keyword()) :: [String.t()]
  def owned_prefixes(opts \\ []) do
    own = Keyword.get(opts, :own_prefix, GitHubConfig.label_prefix())

    case Keyword.get(opts, :roster_fun, &Roster.list/0).() do
      {:ok, %{instances: instances}} ->
        [
          own
          | for(
              %{state: :live, tracker_label_prefix: prefix} <- instances,
              is_binary(prefix),
              do: prefix
            )
        ]
        |> Enum.uniq()

      :disabled ->
        [own]

      {:error, _reason} ->
        ["*", own]
    end
  rescue
    _ -> ["*", Keyword.get(opts, :own_prefix, "agent")]
  end

  @spec stalled(Snapshot.t(), keyword()) :: {:ok, [row()]} | {:error, term()}
  def stalled(snapshot, opts \\ [])

  def stalled(%Snapshot{status: :available, tickets: tickets}, opts) do
    now = Keyword.get(opts, :now, DateTime.utc_now())
    limits = Keyword.get(opts, :limits, @default_limits_ms)
    owned_prefixes = Keyword.get_lazy(opts, :owned_prefixes, fn -> owned_prefixes(opts) end)

    Engine.classify(%{tickets: tickets, now: now, limits: limits, owned_prefixes: owned_prefixes})
  end

  def stalled(%Snapshot{status: status}, _opts), do: {:error, {:snapshot_not_available, status}}
end
