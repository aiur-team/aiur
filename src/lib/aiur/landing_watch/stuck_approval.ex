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

    with {:ok, due?} <- Journal.update(opts, &mark_since(&1, key(observation), now)) do
      if due?, do: attention(observation, issue, opts), else: :ok
    end
  end

  defp mark_since(state, key, now) do
    entry = Map.get(state, key, %{})
    since = Map.get(entry, "approved_stuck_since", now)
    {:ok, Map.put(state, key, Map.put(entry, "approved_stuck_since", since)), now - since >= @threshold_ms}
  end

  defp attention(observation, issue, opts) do
    status = if observation[:mergeable] == "CONFLICTING", do: "CONFLICTING", else: "BLOCKED"
    message = "Approved PR ##{observation.number} for ticket ##{issue} has been CONFLICTING or BLOCKED for at least 30 minutes."
    LandingWatch.emit_once(observation, @marker, "system.pr.landing.approved_stuck", message, "Current GitHub state is #{status}.", true, opts)
  end

  defp clear(observation, opts) do
    key = key(observation)

    case Journal.state(opts) do
      {:ok, %{^key => %{"approved_stuck_since" => _}}} -> Journal.update(opts, &drop_since(&1, key))
      {:ok, _} -> :ok
      {:error, _} = error -> error
    end
  end

  defp drop_since(state, key), do: {:ok, update_in(state, [key], &Map.delete(&1 || %{}, "approved_stuck_since"))}

  defp key(observation), do: "#{observation.number}:#{observation.head}"
end
