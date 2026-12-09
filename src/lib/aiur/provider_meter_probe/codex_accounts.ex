defmodule Aiur.ProviderMeterProbe.CodexAccounts do
  @moduledoc """
  Reads Codex usage once per account, each under its own `CODEX_HOME` (#8805).

  The accounts are `agent.accounts.codex`, or every registered Codex account
  when none is configured. A lone `default` account is not read here: the
  session probe and the backend ledger already describe it.
  """

  alias Aiur.{Accounts, CodexProber, Config}

  require Logger

  # Past the app-server's 30s cold-start wait so a stuck read cleans up itself,
  # and inside the probe batch's 35s budget.
  @read_timeout_ms 32_000
  @week_minutes 10_080

  @doc "The accounts to read one by one, or `[]` when the backend has only its `default` account."
  @spec names(keyword()) :: [String.t()]
  def names(opts) do
    registered = Keyword.get_lazy(opts, :codex_registered, fn -> Enum.map(Accounts.list("codex"), & &1.name) end)

    case configured(opts) do
      [] -> per_account(registered, registered)
      configured -> per_account(configured, registered)
    end
  rescue
    error ->
      Logger.warning("Codex accounts could not be listed: #{Exception.message(error)}")
      []
  end

  defp configured(opts), do: Keyword.get_lazy(opts, :codex_accounts, fn -> Accounts.configured_names("codex") end)

  defp per_account(["default"], registered) when length(registered) <= 1, do: []
  defp per_account(names, _registered), do: names

  @doc """
  Reads and records every named account, returning `{name, {:ok, reading} | {:error, reason}}`.

  The backend ledger gets the limits of the roomiest account that dispatch can
  use: those in `agent.accounts.codex`, or `default` when none are listed.
  """
  @spec read([String.t()], DateTime.t(), keyword()) :: [{String.t(), {:ok, map()} | {:error, atom()}}]
  def read(names, observed_at, opts) do
    fetch = Keyword.get(opts, :codex_fetch_fun, &CodexProber.fetch_limits/2)
    reader = Keyword.get(opts, :codex_usage_reader, &read_account(&1, fetch))
    timeout = Keyword.get(opts, :codex_read_timeout_ms, @read_timeout_ms)

    results =
      names
      |> Task.async_stream(&guarded(reader, &1), timeout: timeout, on_timeout: :kill_task, max_concurrency: max(length(names), 1))
      |> Enum.zip(names)
      |> Enum.map(fn
        {{:ok, {:ok, limits}}, name} -> {name, limits, reading(limits)}
        {{:ok, {:error, reason}}, name} -> {name, nil, {:error, reason}}
        {{:exit, _reason}, name} -> {name, nil, {:error, :timeout}}
      end)

    Enum.each(results, fn {name, _limits, result} -> Accounts.UsageReadings.record("codex", name, result, observed_at) end)
    update_ledger(results, observed_at, opts)
    Enum.map(results, fn {name, _limits, result} -> {name, result} end)
  end

  # A crash reading one account must not take the other readings with it.
  defp guarded(reader, name) do
    reader.(name)
  catch
    kind, reason ->
      Logger.warning("Codex usage read for #{name} crashed: #{Exception.format_banner(kind, reason)}")
      {:error, :probe_failed}
  end

  defp update_ledger(results, observed_at, opts) do
    dispatchable = with [] <- configured(opts), do: ["default"]
    observed = for {name, limits, {:ok, reading}} <- results, name in dispatchable, do: {Enum.max(Enum.map(reading.windows, & &1.used_percent)), limits}
    observe = Keyword.get(opts, :codex_ledger_fun, &CodexProber.observe_ledger/2)

    case Enum.min_by(observed, &elem(&1, 0), fn -> nil end) do
      {_used, limits} -> observe.(limits, observed_at)
      nil -> :ok
    end
  end

  defp read_account(name, fetch) do
    case Enum.find(Accounts.list("codex"), &(&1.name == name)) do
      nil ->
        {:error, :unknown_account}

      account ->
        case fetch.("codex", env: profile_env(name)) do
          {:ok, limits} -> {:ok, limits}
          {:error, reason} -> {:error, failure(account, reason)}
        end
    end
  end

  # A hosted `default` session keeps the daemon's `CODEX_HOME`; elsewhere it is unset.
  defp profile_env("default") do
    if Config.booted_instance_mode() == "hosted", do: [], else: Accounts.profile_env("codex", "default")
  end

  defp profile_env(name), do: Accounts.profile_env("codex", name)

  # A profile with no sign-in file is signed out, unless the app-server never ran.
  defp failure(account, reason) do
    dir = account[:profile_dir]

    cond do
      reason in [:no_workspace_root, :bash_not_found] -> reason
      is_binary(dir) and not File.exists?(Path.join(dir, "auth.json")) -> :no_credentials
      is_atom(reason) -> reason
      true -> :probe_failed
    end
  end

  defp reading(limits) do
    windows =
      for {bucket, fallback, priority} <- [{"primary", "five_hour", 1}, {"secondary", "seven_day", 0}],
          %{"usedPercent" => used} = value <- [limits[bucket]],
          is_number(used) do
        window = window_id(value["windowDurationMins"], fallback)
        %{window: window, label: label(window), priority: priority, coverage: :supported, used_percent: used, resets_at: reset_time(value["resetsAt"])}
      end

    case windows do
      [] -> {:error, :no_usage_data}
      [first | _] -> {:ok, %{window: first.window, used_percent: first.used_percent, resets_at: first.resets_at, windows: windows}}
    end
  end

  defp window_id(minutes, _fallback) when is_number(minutes) and minutes < @week_minutes, do: "five_hour"
  defp window_id(minutes, _fallback) when is_number(minutes) and minutes > @week_minutes, do: "monthly"
  defp window_id(minutes, _fallback) when is_number(minutes), do: "seven_day"
  defp window_id(_unknown, fallback), do: fallback

  defp label("five_hour"), do: "Session (5-hour)"
  defp label("seven_day"), do: "Weekly"
  defp label("monthly"), do: "Monthly"

  defp reset_time(seconds) when is_integer(seconds) do
    case DateTime.from_unix(seconds) do
      {:ok, at} -> at
      _ -> nil
    end
  end

  defp reset_time(value) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, at, _offset} -> at
      _ -> nil
    end
  end

  defp reset_time(_value), do: nil
end
