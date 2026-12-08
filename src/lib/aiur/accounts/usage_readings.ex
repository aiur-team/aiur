defmodule Aiur.Accounts.UsageReadings do
  require Logger

  @moduledoc "Small read model for per-account provider usage observations."

  @key {__MODULE__, :readings}
  @explored_key {__MODULE__, :headroom_explorations}
  @default_max_reading_age_seconds 1800
  @headroom_exploration_window_seconds 120
  @failure_warning_threshold 3
  # Probe failures a fresh `aiur login` fixes, as opposed to a broken endpoint.
  @signed_out_reasons [:no_oauth_token, :token_expired, :unauthorized, :no_credentials]

  @doc "Whether a probe failure means the profile is not signed in."
  @spec signed_out?(term()) :: boolean()
  def signed_out?(reason), do: reason in @signed_out_reasons

  @doc "Operator-facing description of a probe failure, naming the fix for a signed-out profile."
  @spec failure_text(String.t(), term(), String.t()) :: String.t()
  def failure_text(name, reason, harness \\ "claude") do
    cond do
      signed_out?(reason) -> "not signed in; run `aiur login #{harness} #{name}`"
      is_atom(reason) -> Atom.to_string(reason)
      true -> inspect(reason)
    end
  end

  @doc """
  Whether an observation is too old to treat as current.

  The one cutoff for every usage surface: `agent.headroom_reading_max_age_seconds`,
  past which dispatch already scores a reading as unknown (#5747). `aiur
  accounts` and the Models panel's account and window lines all use it.
  """
  @spec stale?(DateTime.t() | nil, DateTime.t()) :: boolean()
  def stale?(observed_at, now \\ DateTime.utc_now())
  def stale?(%DateTime{} = observed_at, %DateTime{} = now), do: DateTime.diff(now, observed_at, :second) > max_reading_age_seconds()
  def stale?(_observed_at, _now), do: false

  @doc "`agent.headroom_reading_max_age_seconds`, the one usage stale cutoff; headroom dispatch reads it here too."
  @spec max_reading_age_seconds() :: pos_integer()
  def max_reading_age_seconds do
    case Aiur.Config.settings() do
      {:ok, %{agent: %{headroom_reading_max_age_seconds: seconds}}} when is_integer(seconds) and seconds > 0 -> seconds
      _unavailable -> @default_max_reading_age_seconds
    end
  rescue
    _error -> @default_max_reading_age_seconds
  end

  @doc """
  The freshness every surface shows for an entry: `:stale` past the cutoff or
  while failing after an earlier good reading, otherwise the recorded
  freshness (`:fresh`, `:cached`, or `:unavailable` with no reading yet).
  """
  @spec freshness(map(), DateTime.t()) :: :fresh | :cached | :stale | :unavailable
  def freshness(entry, now \\ DateTime.utc_now())
  def freshness(%{reading: nil, last_observed_at: %DateTime{}}, _now), do: :stale
  def freshness(%{reading: nil}, _now), do: :unavailable

  def freshness(%{observed_at: observed_at, freshness: freshness}, now) do
    if stale?(observed_at, now), do: :stale, else: freshness
  end

  @doc "When the entry's numbers were actually observed: a failing entry keeps its last good observation time."
  @spec observed_at(map()) :: DateTime.t() | nil
  def observed_at(%{reading: nil} = entry), do: Map.get(entry, :last_observed_at)
  def observed_at(entry), do: Map.get(entry, :observed_at)

  @doc "One line per account whose latest usage probe failed: the failure, its time, and the fix (#7449)."
  @spec failure_lines() :: [String.t()]
  def failure_lines do
    for {{harness, name}, %{reading: nil, reason: reason} = entry} <- Enum.sort(snapshot()), not is_nil(reason) do
      "ACCOUNT #{harness}/#{name} usage probe failing: #{failure_text(name, reason, harness)} " <>
        "(last failed #{DateTime.to_iso8601(entry.observed_at)}, #{Map.get(entry, :consecutive_failures, 1)} in a row)"
    end
  end

  @doc false
  @spec alert_if_failing(String.t(), String.t(), (String.t(), String.t(), keyword() -> term())) :: :ok | term()
  def alert_if_failing(harness, name, alert_fun) do
    # Spelled out per harness: the event catalogue census reads these literals.
    topic = if harness == "codex", do: "system.codex_account.#{name}.usage_probe_failing", else: "system.claude_account.#{name}.usage_probe_failing"
    entry = snapshot(harness, [name])[name]
    label = String.capitalize(harness)

    case entry do
      %{consecutive_failures: failures, previous_consecutive_failures: previous, reason: reason} = current
      when failures == @failure_warning_threshold and previous < @failure_warning_threshold ->
        Logger.warning("#{harness} usage probe failing account=#{name} failures=#{failures} reason=#{inspect(reason)} last_observed_at=#{inspect(current[:last_observed_at])}")
        alert_fun.(topic, "#{label} account #{name} usage probe failed #{failures} times in a row (#{failure_text(name, reason, harness)}).", needs_attention: true, severity: "warning")
        mark_alert(harness, name, true)

      %{consecutive_failures: 0, recovery_alert_open?: true} ->
        alert_fun.(topic <> ".resolved", "#{label} account #{name} usage probe recovered.", needs_attention: false, severity: "info")
        mark_alert(harness, name, false)

      _other ->
        :ok
    end
  end

  defp mark_alert(harness, name, open?) do
    update(fn readings -> Map.update!(readings, {harness, name}, &Map.put(&1, :recovery_alert_open?, open?)) end)
  end

  # Claude and Codex are probed in parallel, so one write must not drop the other's.
  defp update(fun) do
    :global.trans({__MODULE__, self()}, fn -> :persistent_term.put(@key, fun.(snapshot())) end, [node()])
    :ok
  end

  @spec snapshot() :: %{{String.t(), String.t()} => map()}
  def snapshot, do: :persistent_term.get(@key, %{})

  @spec reset() :: :ok
  def reset do
    :persistent_term.erase(@key)
    :persistent_term.erase(@explored_key)
    :ok
  end

  @doc "Whether an unknown or stale account was dispatched recently while awaiting a fresh usage observation."
  @spec recently_explored?(String.t(), String.t(), DateTime.t()) :: boolean()
  def recently_explored?(harness, name, now \\ DateTime.utc_now()) do
    case Map.get(:persistent_term.get(@explored_key, %{}), {harness, name}) do
      %DateTime{} = explored_at ->
        age = DateTime.diff(now, explored_at, :second)
        age >= 0 and age < @headroom_exploration_window_seconds

      _missing ->
        false
    end
  end

  @doc "Mark an account as explored so an unknown reading does not attract a dispatch burst."
  @spec mark_explored(String.t(), String.t(), DateTime.t()) :: :ok
  def mark_explored(harness, name, now \\ DateTime.utc_now()) do
    explored = :persistent_term.get(@explored_key, %{})
    :persistent_term.put(@explored_key, Map.put(explored, {harness, name}, now))
    :ok
  end

  @spec snapshot(String.t(), [String.t()]) :: %{String.t() => map()}
  def snapshot(harness, names) do
    names
    |> Enum.uniq()
    |> Enum.reduce(%{}, fn name, acc ->
      case Map.fetch(snapshot(), {harness, name}) do
        {:ok, reading} -> Map.put(acc, name, reading)
        :error -> acc
      end
    end)
  end

  @doc "Snapshot for account rows, carrying precomputed operator-facing fix text across the CLI component boundary."
  @spec snapshot_for_accounts([String.t()]) :: %{String.t() => map()}
  def snapshot_for_accounts(keys) do
    # A bare key is a Claude account; `codex/<name>` is a Codex one (names cannot contain `/`).
    for key <- keys, {harness, name} = account_key(key), entry = snapshot()[{harness, name}], into: %{} do
      {key, if(signed_out?(entry[:reason]), do: Map.put(entry, :fix, failure_text(name, entry.reason, harness)), else: entry)}
    end
  end

  defp account_key("codex/" <> name), do: {"codex", name}
  defp account_key(name), do: {"claude", name}

  @spec record(String.t(), term(), DateTime.t()) :: :ok
  def record(name, result, observed_at) do
    record("claude", name, result, observed_at)
  end

  @spec record(String.t(), String.t(), term(), DateTime.t()) :: :ok
  def record(harness, name, result, observed_at), do: record(harness, name, result, observed_at, :fresh)

  @spec record(String.t(), String.t(), term(), DateTime.t(), :fresh | :cached) :: :ok
  def record(harness, name, result, observed_at, freshness) do
    if match?({:ok, _reading}, result) and freshness == :fresh do
      clear_explored(harness, name)
    end

    update(fn readings ->
      Map.put(readings, {harness, name}, entry(result, observed_at, freshness, Map.get(readings, {harness, name}, %{})))
    end)
  end

  defp clear_explored(harness, name) do
    explored = :persistent_term.get(@explored_key, %{})
    :persistent_term.put(@explored_key, Map.delete(explored, {harness, name}))
  end

  # Only a fresh read is a new observation, so only it ends a failure streak.
  # A cached read re-serves the last good value, usually because the endpoint
  # just refused (#5747), so it keeps the error that made it cached.
  defp entry({:ok, reading}, observed_at, :fresh, previous) do
    %{
      reading: reading,
      observed_at: observed_at,
      freshness: :fresh,
      reason: nil,
      consecutive_failures: 0,
      recovery_alert_open?: Map.get(previous, :recovery_alert_open?, false)
    }
  end

  defp entry({:ok, reading}, observed_at, freshness, previous) do
    %{reading: reading, observed_at: observed_at, freshness: freshness, reason: Map.get(previous, :reason), consecutive_failures: Map.get(previous, :consecutive_failures, 0)}
  end

  # A failure carries no reading, but remembers when the account was last
  # actually observed so its age stays visible.
  defp entry({:error, reason}, observed_at, _freshness, previous) do
    %{
      reading: nil,
      observed_at: observed_at,
      freshness: :unavailable,
      reason: reason,
      consecutive_failures: Map.get(previous, :consecutive_failures, 0) + 1,
      previous_consecutive_failures: Map.get(previous, :consecutive_failures, 0),
      recovery_alert_open?: Map.get(previous, :recovery_alert_open?, false),
      last_observed_at: last_observed_at(previous)
    }
  end

  defp last_observed_at(%{reading: reading, observed_at: observed_at}) when not is_nil(reading), do: observed_at
  defp last_observed_at(previous), do: Map.get(previous, :last_observed_at)
end
