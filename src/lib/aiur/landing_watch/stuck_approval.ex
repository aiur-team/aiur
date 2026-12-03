defmodule Aiur.LandingWatch.StuckApproval do
  @moduledoc false

  alias Aiur.LandingWatch
  alias Aiur.LandingWatch.{Journal, TicketLookup}

  @threshold_ms 30 * 60_000
  @marker "approved-stuck"

  @spec observe(map(), boolean(), keyword()) :: :ok | {:error, term()}
  def observe(observation, approved?, opts) do
    stuck? = observation[:mergeable] == "CONFLICTING" or observation[:merge_state_status] == "BLOCKED"

    if approved? and stuck? do
      case TicketLookup.fetch(observation, opts) do
        {:ok, issue, state, _, _} when state not in ["foreign", "other"] -> track(observation, issue, opts)
        _ -> :ok
      end
    else
      clear(observation, opts)
    end
  end

  defp track(observation, issue, opts) do
    now = Keyword.get(opts, :now_ms, System.system_time(:millisecond))

    with {:ok, due?} <-
           Journal.update(opts, fn state ->
             entry = Map.get(state, key(observation), %{})
             since = Map.get(entry, "approved_stuck_since", now)
             {:ok, Map.put(state, key(observation), Map.put(entry, "approved_stuck_since", since)), now - since >= @threshold_ms}
           end) do
      if due? do
        status = if observation[:mergeable] == "CONFLICTING", do: "CONFLICTING", else: "BLOCKED"
        message = "Approved PR ##{observation.number} for ticket ##{issue} has been CONFLICTING or BLOCKED for at least 30 minutes."
        LandingWatch.emit_once(observation, @marker, "system.pr.landing.approved_stuck", message, "Current GitHub state is #{status}.", true, opts)
      else
        :ok
      end
    end
  end

  defp clear(observation, opts) do
    key = key(observation)

    with {:ok, state} <- Journal.state(opts) do
      if get_in(state, [key, "approved_stuck_since"]) do
        Journal.update(opts, fn current -> {:ok, update_in(current, [key], &Map.delete(&1 || %{}, "approved_stuck_since"))} end)
      else
        :ok
      end
    end
  end

  defp key(observation), do: "#{observation.number}:#{observation.head}"
end
