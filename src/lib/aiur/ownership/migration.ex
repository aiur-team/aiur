defmodule Aiur.Ownership.Migration do
  @moduledoc """
  `aiur ownership migrate`: turn today's `agent:<state>` / `nuc:<state>` labels into ownership records.

  `plan/2` is pure. A ticket is claimed only when its *state* labels (`<prefix>:<known state>`)
  name exactly one mapped prefix; `agent:parked`, `agent:queued` and other non-state labels never
  count. `apply/2` claims through `Aiur.Ownership.GitHubRef` (create-if-absent compare-and-set,
  every write paced by the GitHub budget broker); a loss or unknown outcome is reported, never
  retried or inferred.
  """

  alias Aiur.GitHub.StatePolicy

  @type target :: %{gateway_id: String.t(), gateway_label: String.t(), daemon_key: String.t()}
  @type owner :: Aiur.Ownership.Record.t() | {:unknown, term()} | nil
  @type ticket :: %{ticket: String.t(), labels: [String.t()], owner: owner()}
  @type action ::
          {:claim, String.t(), target()}
          | {:already, String.t(), String.t()}
          | {:conflict, String.t(), [labelled: String.t(), owner: String.t()]}
          | {:unknown, String.t(), term()}
          | {:ambiguous, String.t(), [String.t()]}
          | {:skip, String.t(), :no_state_label}

  @doc "One action per input ticket, in order. The map assigns prefixes to resolved owners."
  @spec plan([ticket()], %{String.t() => target()}) :: [action()]
  def plan(tickets, map) do
    map = Map.new(map, fn {prefix, gateway} -> {norm(prefix), gateway} end)
    Enum.map(tickets, &plan_one(&1, map))
  end

  @doc "Mapped prefixes that occur in no open ticket state label."
  @spec unmatched_prefixes([%{labels: [String.t()]}], [String.t()]) :: [String.t()]
  def unmatched_prefixes(tickets, prefixes) do
    seen = tickets |> Enum.flat_map(&ticket_prefixes/1) |> MapSet.new()
    prefixes |> Enum.map(&norm/1) |> Enum.uniq() |> Enum.reject(&MapSet.member?(seen, &1)) |> Enum.sort()
  end

  defp plan_one(%{ticket: t} = ticket, map) do
    prefixes = ticket |> ticket_prefixes() |> Enum.filter(&Map.has_key?(map, &1)) |> Enum.uniq() |> Enum.sort()

    case prefixes do
      [] -> {:skip, t, :no_state_label}
      [prefix] -> decide(t, Map.fetch!(map, prefix), ticket[:owner])
      many -> {:ambiguous, t, many}
    end
  end

  # A record we could not read is never absent: report it, do not plan a claim over it.
  defp decide(t, _gateway, {:unknown, reason}), do: {:unknown, t, reason}
  defp decide(t, gateway, nil), do: {:claim, t, gateway}
  defp decide(t, gateway, %{state: "released"}), do: {:claim, t, gateway}

  defp decide(t, %{gateway_id: id, daemon_key: key}, %{gateway_id: id, daemon_key: key}), do: {:already, t, id}

  defp decide(t, target, owner),
    do: {:conflict, t, labelled: "#{target.gateway_id}/#{target.daemon_key}", owner: "#{owner.gateway_id}/#{owner.daemon_key}"}

  defp ticket_prefixes(%{labels: labels}), do: Enum.flat_map(labels, &state_prefix/1)

  defp state_prefix(label) do
    case label |> norm() |> String.split(":", parts: 2) do
      [prefix, state] -> if state in StatePolicy.known_states(), do: [prefix], else: []
      _ -> []
    end
  end

  defp norm(s), do: s |> String.trim() |> String.downcase()

  @doc """
  Performs the `:claim` actions one at a time with `opts[:claim_fun].(ticket, gateway)`, returning
  `{:won, _} | {:lost, _} | {:unknown, _}`. Only `:won` is a write.
  """
  @spec apply([action()], keyword()) :: map()
  def apply(actions, opts) do
    claim_fun = Keyword.fetch!(opts, :claim_fun)
    zero = %{claimed: 0, already: 0, lost: 0, unknown: 0, conflict: 0, ambiguous: [], skipped: 0, writes: 0}
    Enum.reduce(actions, zero, &tally(&1, &2, claim_fun))
  end

  defp tally({:claim, t, gateway}, acc, claim_fun) do
    case claim_fun.(t, gateway) do
      {:won, _} -> %{acc | claimed: acc.claimed + 1, writes: acc.writes + 1}
      {:lost, _} -> %{acc | lost: acc.lost + 1}
      {:unknown, _} -> %{acc | unknown: acc.unknown + 1}
    end
  end

  defp tally({:already, _, _}, acc, _), do: %{acc | already: acc.already + 1}
  defp tally({:conflict, _, _}, acc, _), do: %{acc | conflict: acc.conflict + 1}
  defp tally({:ambiguous, t, prefixes}, acc, _), do: %{acc | ambiguous: acc.ambiguous ++ [{t, prefixes}]}
  defp tally({:unknown, _, _}, acc, _), do: %{acc | unknown: acc.unknown + 1}
  defp tally({:skip, _, _}, acc, _), do: %{acc | skipped: acc.skipped + 1}
end
