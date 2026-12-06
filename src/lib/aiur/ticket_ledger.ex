defmodule Aiur.TicketLedger do
  @moduledoc """
  Classifies open-ticket snapshots by age for operator review.

  This is a pure projection: callers supply the snapshot, policy and clock so
  the CLI, daemon and tests share one definition of a stalled ticket.
  """

  alias Aiur.Gateway.Registry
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
    own = Keyword.get_lazy(opts, :own_prefix, &GitHubConfig.label_prefix/0)
    peers = Keyword.get_lazy(opts, :peer_prefixes, &GitHubConfig.peer_prefixes/0)

    with {:ok, %{instances: registered}} <- Keyword.get(opts, :registry_fun, &Registry.get/0).(),
         {:ok, live} <- live_prefixes(Keyword.get(opts, :roster_fun, &Roster.list/0).()) do
      registered_prefixes = for {_, %{"label_prefix" => prefix}} <- registered, do: prefix

      [own | peers ++ registered_prefixes ++ live]
      |> Enum.map(&String.downcase/1)
      |> Enum.uniq()
    else
      {:error, _reason} -> [String.downcase(own), "*"]
    end
  rescue
    _ -> [String.downcase(Keyword.get(opts, :own_prefix, "agent")), "*"]
  end

  defp live_prefixes({:ok, %{instances: instances}}) do
    {:ok, for(%{state: :live, tracker_label_prefix: prefix} <- instances, is_binary(prefix), do: prefix)}
  end

  defp live_prefixes(:disabled), do: {:ok, []}
  defp live_prefixes({:error, _reason} = error), do: error

  @spec stalled(Snapshot.t(), keyword()) :: {:ok, [row()]} | {:error, term()}
  def stalled(snapshot, opts \\ [])

  def stalled(%Snapshot{status: :available, tickets: tickets}, opts) do
    now = Keyword.get(opts, :now, DateTime.utc_now())
    limits = Keyword.get(opts, :limits, @default_limits_ms)
    owned_prefixes = classification_prefixes(opts)

    Engine.classify(%{tickets: tickets, now: now, limits: limits, owned_prefixes: owned_prefixes})
  end

  def stalled(%Snapshot{status: status}, _opts), do: {:error, {:snapshot_not_available, status}}

  @doc false
  @spec monitor_rows(Snapshot.t(), keyword()) :: {:ok, [row()], boolean()} | {:error, term()}
  def monitor_rows(snapshot, opts) do
    prefixes = classification_prefixes(opts)
    local_label_start = "#{List.first(prefixes)}:"

    with {:ok, rows} <- stalled(snapshot, Keyword.put(opts, :owned_prefixes, prefixes)) do
      local = Enum.filter(rows, &(&1.reason == :orphaned_prefix or String.starts_with?(&1.state_label, local_label_start)))
      {:ok, local, "*" not in prefixes}
    end
  end

  defp classification_prefixes(opts) do
    case Keyword.fetch(opts, :owned_prefixes) do
      {:ok, prefixes} -> Enum.map(prefixes, &String.downcase/1)
      :error -> owned_prefixes(opts)
    end
  end
end
