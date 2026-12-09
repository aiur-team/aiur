defmodule Aiur.AccountsCLI do
  @moduledoc false

  alias Aiur.Accounts
  alias Aiur.Accounts.Shims.{Claude, Codex}
  alias Aiur.CodingAgent.HeadroomDispatch

  @spec accounts(boolean(), String.t() | nil) :: :ok | {:error, term()}
  def accounts(json, harness \\ nil)

  @doc false
  @spec accounts(boolean(), ([String.t()] -> map())) :: :ok
  def accounts(json, snapshot_fun) when is_function(snapshot_fun, 1) do
    render_accounts(json, nil, snapshot_fun, true)
  end

  def accounts(json, harness), do: render_accounts(json, harness, %{}, false)

  @doc false
  @spec accounts(boolean(), String.t() | nil, ([String.t()] -> map())) :: :ok
  def accounts(json, harness, snapshot_fun) when is_function(snapshot_fun, 1) do
    render_accounts(json, harness, snapshot_fun, true)
  end

  @doc false
  @spec accounts(boolean(), String.t() | nil, ([String.t()] -> map()), (String.t() -> map() | nil)) :: :ok
  def accounts(json, harness, snapshot_fun, ledger_fun) when is_function(snapshot_fun, 1) and is_function(ledger_fun, 1) do
    render_accounts(json, harness, snapshot_fun, true, ledger_fun)
  end

  @doc """
  The rows `aiur accounts --json` prints, read inside the daemon from its polled
  usage observations. A missing observation keeps its reason in `freshness`.
  """
  @spec rows(String.t() | nil, ([String.t()] -> map())) :: [map()]
  @spec rows(String.t() | nil, ([String.t()] -> map()), (String.t() -> map() | nil)) :: [map()]
  def rows(harness, snapshot_fun, ledger_fun \\ &ledger_reading/1) when is_function(snapshot_fun, 1) and is_function(ledger_fun, 1) do
    build_rows(harness, snapshot_fun, true, ledger_fun)
  end

  defp render_accounts(json, harness, snapshot_fun, daemon_available?, ledger_fun \\ &ledger_reading/1) do
    rows = build_rows(harness, snapshot_fun, daemon_available?, ledger_fun)
    if json, do: IO.puts(Jason.encode!(rows)), else: Enum.each(rows, &print_row/1)
    :ok
  end

  defp build_rows(harness, snapshot_fun, daemon_available?, ledger_fun) do
    accounts = Accounts.list(harness)
    registered = Enum.frequencies_by(accounts, & &1.harness)
    keys = for account <- accounts, key = meter_key(account, registered), do: key

    snapshots =
      if is_function(snapshot_fun, 1) do
        if keys == [], do: %{}, else: snapshot_fun.(keys)
      else
        snapshot_fun
      end

    declared = Map.new(accounts, &{&1.harness, Accounts.declared_names(&1.harness)})
    duplicates = Accounts.duplicates(accounts, &Map.get(declared, &1, []))
    # A second profile of one login is the same quota, not a second account.
    per_harness = accounts |> Enum.reject(&Map.has_key?(duplicates, {&1.harness, &1.name})) |> Enum.frequencies_by(& &1.harness)

    Enum.map(accounts, fn account ->
      kept = duplicates[{account.harness, account.name}]
      key = meter_key(account, registered)
      ledger? = daemon_available? and is_nil(kept) and ledger_only?(account, key, per_harness)

      account
      |> account_row(key, snapshots, daemon_available?)
      |> with_ledger(ledger? && ledger_fun.(account.harness))
      |> flag(kept, daemon_available? and unconfigured?(account, declared[account.harness]))
    end)
  end

  # A polled meter outranks the backend ledger.
  defp ledger_only?(%{harness: harness}, nil, per_harness), do: Aiur.CodingAgent.family_for(harness) != "claude" and Map.get(per_harness, harness) == 1
  defp ledger_only?(_account, _key, _per_harness), do: false

  # With no `agent.accounts.claude`, only `default` is polled.
  defp unconfigured?(%{harness: "claude", name: name}, []), do: name != "default"
  defp unconfigured?(_account, []), do: false
  defp unconfigured?(%{name: name}, declared), do: name not in declared

  @unread [nil, "usage_not_observed", "usage_not_polled", "stale"]
  @figures [:weekly_percent, :five_hour_percent, :remaining_percent, :weekly_resets_at, :five_hour_resets_at, :observed_at, :age_ms]

  defp flag(row, kept, _unconfigured?) when is_binary(kept) do
    row
    |> Map.merge(Map.new(@figures, &{&1, nil}))
    |> Map.merge(%{duplicate_of: kept, freshness: "duplicate", fix: duplicate_fix(row.harness, row.name, kept)})
  end

  defp flag(row, nil, true) do
    if Map.get(row, :freshness) in @unread do
      logout = if row.name == "default", do: "", else: ", or run `aiur logout #{row.harness} #{row.name}`"

      row
      |> Map.merge(Map.new(@figures, &{&1, nil}))
      |> Map.merge(%{freshness: "not_configured", fix: "add #{row.name} to agent.accounts.#{row.harness}#{logout}"})
    else
      row
    end
  end

  defp flag(row, nil, false), do: row

  # `default` is the harness's own profile and cannot be logged out.
  defp duplicate_fix(harness, "default", kept), do: "same login as #{kept}; keep only one of them in agent.accounts.#{harness}"
  defp duplicate_fix(harness, name, kept), do: "same login as #{kept}; run `aiur logout #{harness} #{name}`"

  # A profile not yet signed in has no identity to compare.
  defp warn_prepared_login(_harness, _name, true), do: :ok
  defp warn_prepared_login(harness, name, false), do: warn_duplicate_login(harness, name)

  defp warn_duplicate_login(harness, name) do
    # Configured entries are kept first; otherwise the entry already there wins.
    accounts = Accounts.list(harness)
    declared = Accounts.declared_names(harness)
    preferred = declared ++ (Enum.map(accounts, & &1.name) -- [name | declared])

    accounts
    |> Accounts.duplicates(fn _harness -> preferred end)
    |> Enum.filter(fn {{_harness, later}, kept} -> name in [later, kept] end)
    |> Enum.each(fn {{_harness, later}, kept} ->
      IO.puts(:stderr, "aiur: warning: #{harness}:#{later} is the #{duplicate_fix(harness, later, kept)}")
    end)
  end

  # The key of an account's polled meter, or `nil` when only the ledger describes it.
  defp meter_key(%{harness: "claude", name: name}, _registered), do: name
  defp meter_key(%{harness: "codex", name: name}, %{"codex" => count}) when count > 1, do: "codex/" <> name
  defp meter_key(_account, _registered), do: nil

  @spec login(String.t(), String.t() | nil) :: :ok | {:error, term()}
  def login(name, dir), do: login("claude", name, dir)

  @spec login(String.t(), String.t(), String.t() | nil) :: :ok | {:error, term()}
  def login(harness, name, dir) do
    with :ok <- maybe_validate_and_register(harness, name, dir),
         :ok <- login_registered_account(harness, name) do
      warn_duplicate_login(harness, name)
    end
  end

  defp login_registered_account(harness, name) do
    case Accounts.capability(harness) do
      {:ok, %{kind: :api_key}} -> :ok
      _ -> login_profile(harness, name)
    end
  end

  defp login_profile(harness, name) do
    case login_decision(harness, name) do
      {:ok, _profile_dir, false} -> print_registered_identity(harness, name)
      {:ok, profile_dir, true} -> launch_profile_login(harness, name, profile_dir)
      {:error, reason} -> {:error, reason}
    end
  end

  defp launch_profile_login(harness, name, profile_dir) do
    if stdin_tty?() do
      before = credentials_snapshot(harness, profile_dir)

      with :ok <- launch_login(Accounts.login_command(harness, name)) do
        verify_credentials_changed(harness, profile_dir, before)
      end
    else
      {:error, "profile is not signed in; run `aiur login #{harness} #{name}` in an interactive terminal"}
    end
  end

  # An interrupted login can exit 0 and leave the credentials untouched.
  @doc false
  @spec verify_credentials_changed(String.t(), Path.t() | nil, binary() | nil) :: :ok | {:error, String.t()}
  def verify_credentials_changed("claude", profile_dir, before) do
    # nil means no credentials file (e.g. keychain storage): nothing to compare.
    if before != nil and credentials_snapshot("claude", profile_dir) == before, do: {:error, "login did not update the credentials file; run `aiur login claude <name>` again"}, else: :ok
  end

  def verify_credentials_changed(_harness, _profile_dir, _before), do: :ok

  defp credentials_snapshot("claude", profile_dir) do
    dir = profile_dir || Path.join(System.get_env("HOME") || "~", ".claude")

    case File.read(Path.join(dir, ".credentials.json")) do
      {:ok, contents} -> contents
      _ -> nil
    end
  end

  defp credentials_snapshot(_harness, _profile_dir), do: nil

  defp print_registered_identity(harness, name) do
    identity =
      case Enum.find(Accounts.list(harness), &(&1.name == name)) do
        %{profile_dir: dir} -> shim_identity(harness, dir)
        _ -> %{}
      end

    label = Map.get(identity, "email") || Map.get(identity, "account_id") || Map.get(identity, "organization") || "profile"
    IO.puts("registered #{harness}:#{name} (signed in as #{label})")
    :ok
  end

  @doc false
  @spec login_decision(String.t(), String.t()) :: {:ok, Path.t() | nil, boolean()} | {:error, term()}
  def login_decision(harness, name) do
    case Enum.find(Accounts.list(harness), &(&1.name == name)) do
      %{profile_dir: profile_dir} -> {:ok, profile_dir, not signed_in?(harness, profile_dir)}
      nil -> {:error, :unknown_account}
    end
  end

  defp signed_in?(harness, profile_dir), do: map_size(shim_identity(harness, profile_dir)) > 0

  defp stdin_tty? do
    case :io.getopts(:standard_io) do
      opts when is_list(opts) -> Keyword.get(opts, :terminal, false)
      _ -> false
    end
  end

  defp shim_identity("claude", dir), do: Claude.identity(dir)
  defp shim_identity("codex", dir), do: Codex.identity(dir)
  defp shim_identity(_, _dir), do: %{}

  defp launch_login({command, args}) when is_binary(command) and is_list(args) do
    {_output, status} = System.cmd(command, args, into: IO.stream(:stdio, :line))
    if status == 0, do: :ok, else: {:error, :login_failed}
  end

  defp launch_login({:error, reason}), do: {:error, reason}

  @spec prepare_login(String.t(), String.t() | nil) :: {:ok, Path.t()} | {:error, term()}
  def prepare_login(name, dir), do: prepare_login("claude", name, dir)

  @spec prepare_login(String.t(), String.t(), String.t() | nil) :: {:ok, Path.t()} | {:error, term()}
  def prepare_login(harness, name, dir) do
    with :ok <- validate_dir(dir),
         :ok <- Accounts.register(harness, name, dir),
         %{profile_dir: profile_dir} <- Enum.find(Accounts.list(harness), &(&1.name == name)),
         true <- is_binary(profile_dir) do
      {:ok, profile_dir}
    else
      false -> {:error, :profile_directory_missing}
      nil -> {:error, :unknown_account}
      {:error, _} = error -> error
    end
  end

  @spec prepare_login_result(String.t(), String.t(), String.t() | nil) :: {:ok, Path.t() | nil, boolean()} | {:error, term()}
  def prepare_login_result(harness, name, dir) do
    case Accounts.capability(harness) do
      {:ok, %{kind: :api_key}} ->
        with :ok <- maybe_validate_and_register(harness, name, dir), do: {:ok, nil, false}

      {:ok, %{reason: reason}} ->
        {:error, {:unsupported_account_backend, reason}}

      _ ->
        with {:ok, profile_dir} <- prepare_login(harness, name, dir),
             {:ok, _profile_dir, login_needed} <- login_decision(harness, name) do
          warn_prepared_login(harness, name, login_needed)
          {:ok, profile_dir, login_needed}
        end
    end
  end

  @spec maybe_validate_and_register(String.t(), String.t(), String.t() | nil) :: :ok | {:error, term()}
  defp maybe_validate_and_register(harness, name, dir) do
    case Accounts.capability(harness) do
      {:ok, %{kind: :api_key}} ->
        if is_nil(dir), do: Accounts.register(harness, name), else: {:error, :api_key_account_does_not_use_profile_dir}

      {:ok, %{reason: reason}} ->
        {:error, {:unsupported_account_backend, reason}}

      _ ->
        with {:ok, _profile_dir} <- prepare_login(harness, name, dir), do: :ok
    end
  end

  @spec logout(String.t(), String.t(), boolean()) :: :ok | {:error, term()}
  def logout(harness, name, purge), do: Accounts.logout(harness, name, purge)
  @spec logout(String.t(), boolean()) :: :ok | {:error, term()}
  def logout(name, purge), do: Accounts.logout(name, purge)

  defp validate_dir(nil), do: :ok

  defp validate_dir(dir) when is_binary(dir) do
    if String.ends_with?(dir, "/"), do: {:error, :trailing_slash_in_dir}, else: :ok
  end

  defp account_row(%{name: name, harness: harness, api_key_env: _env_name}, _key, _snapshots, _daemon_available?) do
    %{name: name, harness: harness, identity: nil, usage: "usage unavailable", remaining_percent: nil, observed_at: nil, age_ms: nil}
  end

  defp account_row(%{name: name, harness: harness, profile_dir: dir}, key, snapshots, daemon_available?) do
    identity = identity(harness, dir)

    case snapshot_for(key, snapshots, daemon_available?) do
      {:ok, entry} -> metered_row(name, harness, identity, entry)
      {:error, reason} -> usage_unavailable_row(name, harness, identity, freshness(reason))
    end
  end

  # Freshness and the stale cutoff come from the usage readings, the rule the
  # Models panel uses too. Only metered rows carry `last_error` (#5747).
  defp metered_row(name, harness, identity, %{reading: reading} = entry) when is_map(reading) do
    observed_at = entry.observed_at

    name
    |> usage_unavailable_row(harness, identity, Atom.to_string(HeadroomDispatch.usage_freshness(entry)))
    |> Map.merge(%{
      weekly_percent: percent(reading.windows, "seven_day"),
      five_hour_percent: percent(reading.windows, "five_hour"),
      remaining_percent: HeadroomDispatch.remaining_percent(%{windows: Map.new(~w(five_hour seven_day monthly), &{&1, percent(reading.windows, &1)})}),
      weekly_resets_at: resets_at(reading.windows, "seven_day"),
      five_hour_resets_at: resets_at(reading.windows, "five_hour"),
      observed_at: DateTime.to_iso8601(observed_at),
      age_ms: age_ms_since(observed_at)
    })
    |> with_failure(entry)
  end

  # The probe is failing. After an earlier good reading the row is stale with
  # that reading's age; with none since boot it names the failure. Either way
  # it says why the reading is not moving.
  defp metered_row(name, harness, identity, entry) do
    reason = Map.get(entry, :reason)

    case HeadroomDispatch.usage_observed_at(entry) do
      %DateTime{} = last_observed_at ->
        name
        |> usage_unavailable_row(harness, identity, "stale")
        |> Map.merge(%{observed_at: DateTime.to_iso8601(last_observed_at), age_ms: age_ms_since(last_observed_at)})
        |> with_failure(entry)

      nil ->
        name |> usage_unavailable_row(harness, identity, freshness(reason)) |> with_failure(entry)
    end
  end

  # A failing probe says when it last failed and, for a signed-out profile,
  # the command that fixes it (#7449).
  defp with_failure(row, %{reason: reason} = entry) when not is_nil(reason) do
    failed_at = if is_nil(Map.get(entry, :reading)), do: Map.get(entry, :observed_at)

    row
    |> Map.merge(%{last_error: freshness(reason), last_error_at: failed_at && DateTime.to_iso8601(failed_at)})
    |> then(&if(entry[:fix], do: Map.put(&1, :fix, entry.fix), else: &1))
  end

  defp with_failure(row, _entry), do: Map.put(row, :last_error, nil)

  defp age_ms_since(observed_at), do: max(DateTime.diff(DateTime.utc_now(), observed_at, :millisecond), 0)

  defp identity("claude", dir), do: Claude.identity(dir)
  defp identity("codex", dir), do: Codex.identity(dir)
  defp identity(_harness, _dir), do: %{}

  defp snapshot_for(nil, _snapshots, true), do: {:error, :usage_not_polled}
  defp snapshot_for(nil, _snapshots, false), do: {:error, :daemon_not_running}

  defp snapshot_for(key, snapshots, daemon_available?) do
    case snapshots do
      %{^key => %{reading: reading, observed_at: _observed_at} = entry} when is_map(reading) ->
        {:ok, entry}

      %{^key => %{freshness: :unavailable, reason: _reason} = entry} ->
        {:ok, entry}

      _missing ->
        {:error, if(daemon_available?, do: :usage_not_observed, else: :daemon_not_running)}
    end
  end

  defp usage_unavailable_row(name, harness, identity, freshness) do
    %{
      name: name,
      harness: harness,
      email: identity["email"],
      org: identity["organization"] || identity["orgName"],
      seat_tier: identity["seatTier"] || identity["subscriptionType"],
      identity: identity,
      weekly_percent: nil,
      five_hour_percent: nil,
      remaining_percent: nil,
      freshness: freshness,
      observed_at: nil,
      age_ms: nil
    }
  end

  # A backend without a per-account meter (a lone Codex account) reads the usage
  # ledger that its sessions and the background probe write (#3960). The ledger is
  # per backend, so it only describes a backend with a single account.
  # A reading older than `agent.headroom_reading_max_age_seconds` is stale:
  # its numbers are not shown, only its age.
  defp with_ledger(row, %{stale: true} = reading) do
    Map.merge(row, %{freshness: "stale_ledger", age_ms: age_ms(reading)})
  end

  defp with_ledger(row, %{windows: windows} = reading) do
    Map.merge(row, %{
      weekly_percent: round_percent(windows["weekly"]),
      five_hour_percent: round_percent(windows["short"]),
      remaining_percent: HeadroomDispatch.remaining_percent(reading),
      weekly_resets_at: upcoming(reading[:resets]["weekly"]),
      five_hour_resets_at: upcoming(reading[:resets]["short"]),
      freshness: "ledger",
      age_ms: age_ms(reading)
    })
  end

  defp with_ledger(row, _no_reading), do: row

  defp age_ms(%{age_seconds: age}) when is_integer(age), do: age * 1000
  defp age_ms(_reading), do: nil

  defp round_percent(value) when is_number(value), do: round(value)
  defp round_percent(_value), do: nil

  defp ledger_reading(harness) do
    HeadroomDispatch.backend_reading(harness)
  rescue
    _ -> nil
  end

  defp freshness(reason) when is_atom(reason), do: Atom.to_string(reason)
  defp freshness(_reason), do: "unavailable"

  defp percent(windows, id) do
    case Enum.find(windows, &(&1.window == id)) do
      %{used_percent: percent} -> percent
      _missing -> nil
    end
  end

  # A reset that is missing or already past is unknown, never "now" (#8807).
  defp resets_at(windows, id) do
    case Enum.find(windows, &(&1.window == id)) do
      %{resets_at: at} -> upcoming(at)
      _missing -> nil
    end
  end

  defp upcoming(%DateTime{} = at), do: if(DateTime.compare(at, DateTime.utc_now()) == :gt, do: DateTime.to_iso8601(at))
  defp upcoming(_unknown), do: nil

  defp print_row(row) do
    fields =
      if Map.get(row, :identity) == nil,
        do: [:name, :harness, :usage, :remaining_percent] ++ Enum.filter([:freshness, :fix], &Map.has_key?(row, &1)),
        else:
          [:name, :harness, :email, :org, :seat_tier, :remaining_percent, :weekly_percent, :five_hour_percent, :freshness, :age_ms] ++
            Enum.filter([:duplicate_of, :last_error, :last_error_at, :fix], &Map.has_key?(row, &1))

    IO.puts(Enum.map_join(fields, "  ", fn key -> "#{key}=#{inspect(Map.get(row, key))}" end))
  end
end
