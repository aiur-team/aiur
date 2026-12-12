defmodule Aiur.CodingAgent.HeadroomDispatch do
  @moduledoc """
  Claim-time selection for `agent.account_selection: headroom` (#3960) and `smart` (#8684).

  `Aiur.CodingAgent.select_for_dispatch/2` calls `select/3` when the policy is
  on. This module builds the candidate set, gathers one usage reading per
  candidate, and hands both to the pure ranker `Aiur.Accounts.Headroom`.

  ## Candidates

  * Routes: the complexity level's `agent.routing` value. A list value names
    every route allowed for that level; a single string allows one route,
    which is the behaviour of a routing table before this policy. A level with
    no routing entry uses `agent.priority`.
  * Each route is then filtered by the caller's existing gates (dispatchable
    backend, route credentials, peak pricing), and expanded into one candidate
    per account in `agent.accounts[<backend>]`. A backend with no listed
    accounts is one implicit account.
  * A `model:` label (or a backend that the rate-limit fallback pinned) still
    pins the backend. Headroom then only picks the account.

  ## Readings

  * A backend that the usage ledger (`model-usage.json`) marks as limited is
    exhausted. With two or more Codex accounts, an account whose own meter was
    read after that limit is judged by its meter instead (#8805).
  * A named account uses the daemon's polled per-account meter
    (`Aiur.Accounts.UsageReadings`). The daemon polls Claude and Codex accounts.
  * A backend with one account uses the ledger's usage windows. Codex writes
    these from `account/rateLimits/read` at session start and from the
    background probe, so a lone Codex account competes with real numbers. With
    two or more accounts the ledger cannot tell them apart, so an account with
    no meter reading is unknown.
  * Anything else is unknown. Unknown is never shown as a number.
  """

  require Logger

  alias Aiur.Accounts
  alias Aiur.Accounts.Availability
  alias Aiur.Accounts.{Headroom, UsageReadings}
  alias Aiur.{CodexProber, CodingAgent, Config, Issue, ModelAvailability}
  alias Aiur.CodingAgent.{CapacityGate, DispatchOrder, SmartDispatch, UsageFloorGate}
  alias Aiur.Config.RoutingValue

  @policies ~w(headroom smart)
  @ledger_windows [{"hourly", "short"}, {"weekly", "weekly"}, {"monthly", "monthly"}]

  @doc "Whether `agent.account_selection` is `headroom` or `smart`. Pass `account_selection:` to override."
  @spec enabled?(keyword()) :: boolean()
  def enabled?(opts \\ []), do: selection(opts) in @policies

  @doc """
  Chooses the backend, route and account for one claim.

  `eligible` applies the caller's route gates to a list of routes. Returns the
  issue with `selected_backend`, `selected_model`, `selected_account` and
  `dispatch_selection` set, or `{:all_limited, routes}` when every candidate
  is exhausted or held. A pin waits only when the capacity policy holds every account.
  """
  @spec select(Issue.t(), ([String.t()] -> [String.t()]), keyword()) :: {:ok, Issue.t()} | {:all_limited, [String.t()]}
  def select(%Issue{} = issue, eligible, opts \\ []) when is_function(eligible, 1) do
    case pinned_backend(issue, opts) do
      nil -> select_route(issue, eligible, opts)
      backend -> select_pinned_account(issue, backend, opts)
    end
  end

  @doc """
  Routes allowed for a complexity level, or `nil` when routing does not name
  the level. A string value is a one-route list.
  """
  @spec level_routes(Issue.t(), keyword()) :: [String.t()] | nil
  def level_routes(%Issue{} = issue, opts \\ []) do
    with level when is_integer(level) <- CodingAgent.complexity_level(issue),
         [_ | _] = routes <- Map.get(routing_candidates(opts), level) do
      routes
    else
      _ -> nil
    end
  end

  @doc """
  Every routing level's allowed routes as lists. Reads the `routing_candidates`
  that config validation derives from list values, and falls back to the
  single-string routing table.
  """
  @spec routing_candidates(keyword()) :: %{optional(pos_integer()) => [String.t()]}
  def routing_candidates(opts \\ []), do: Keyword.get_lazy(opts, :routing_candidates, &configured_routing_candidates/0)

  @doc """
  Runner options with the account a headroom dispatch chose as
  `account_name`. An `account_name` already present (a rate-limit account
  move) wins. The account applies only when `session_backend` is the backend
  that was scored.
  """
  @spec account_opts(Issue.t(), String.t(), keyword()) :: keyword()
  def account_opts(%Issue{dispatch_selection: %{backend: backend, account: account}}, session_backend, opts)
      when is_binary(account) and is_binary(backend) do
    if account_backend(backend) == account_backend(session_backend), do: Keyword.put_new(opts, :account_name, account), else: opts
  end

  def account_opts(_issue, _session_backend, opts), do: opts

  @doc """
  Puts the headroom summary on the session options as
  `account_selection_reason`, so `aiur status` and `aiur agents` show the
  choice and every alternative's score, also for a backend with one implicit
  account.
  """
  @spec put_selection_reason(keyword(), Issue.t()) :: keyword()
  def put_selection_reason(session_opts, %Issue{dispatch_selection: %{summary: summary}}) when is_binary(summary),
    do: Keyword.put(session_opts, :account_selection_reason, summary)

  def put_selection_reason(session_opts, _issue), do: session_opts

  @doc """
  The usage-ledger reading for a backend, in the ranker's reading shape, or
  `nil` when the ledger has no current usage window for it.

  The ledger is written only when a session of that backend starts or reports
  its limits, or when the background probe runs (only while every candidate is
  limited). A backend that is not getting work can therefore hold a reading
  that is days old, and usage only rises inside a window. Stale readings trigger
  a non-blocking Codex probe; until refreshed, they continue to score as unknown.
  """
  @spec backend_reading(String.t(), keyword()) :: Headroom.reading()
  def backend_reading(backend, opts \\ []) do
    now = Keyword.get(opts, :now, DateTime.utc_now())
    entry = get_in(ledger_state(opts), ["backends", ModelAvailability.backend_key(backend)]) || %{}

    windows =
      for {key, label} <- @ledger_windows, used = window_used(Map.get(entry, key), now), into: %{}, do: {label, used}

    resets =
      for {key, label} <- @ledger_windows, Map.has_key?(windows, label), reset = ledger_reset(Map.get(entry, key)), into: %{}, do: {label, reset}

    if windows == %{}, do: nil, else: with_age(%{windows: windows, resets: resets, source: "ledger"}, parse_time(entry["observed_at"]), now, opts)
  end

  @doc "Readings older than this many seconds score as unknown. Pass `max_reading_age_seconds:` to override."
  @spec max_reading_age_seconds(keyword()) :: pos_integer()
  def max_reading_age_seconds(opts \\ []), do: Keyword.get_lazy(opts, :max_reading_age_seconds, &configured_max_age/0)

  @doc "Freshness every usage surface shows for a polled account entry (`Aiur.Accounts.UsageReadings.freshness/2`)."
  @spec usage_freshness(map()) :: :fresh | :cached | :stale | :unavailable
  def usage_freshness(entry), do: UsageReadings.freshness(entry)

  @doc "When a polled account entry was last actually observed (`Aiur.Accounts.UsageReadings.observed_at/1`)."
  @spec usage_observed_at(map()) :: DateTime.t() | nil
  def usage_observed_at(entry), do: UsageReadings.observed_at(entry)

  @doc "Remaining percent of a reading's binding window, or `nil` when unknown (`Aiur.Accounts.Headroom`)."
  @spec remaining_percent(Headroom.reading()) :: non_neg_integer() | nil
  def remaining_percent(reading), do: Headroom.remaining_percent(reading)

  defp select_route(issue, eligible, opts) do
    routes =
      case eligible.(level_routes(issue, opts) || Keyword.get_lazy(opts, :backends, &Config.switch_model_on_ratelimit/0)) do
        [] -> [Keyword.get_lazy(opts, :default_backend, &Config.agent_kind/0)]
        routes -> routes
      end

    candidates = DispatchOrder.candidates(routes, opts)

    readings = readings(candidates, opts)
    # The capacity policy holds or defers a candidate; the rest keep their score (#7504, #7889).
    %{allowed: allowed, floor_held: held, entries: entries} = CapacityGate.evaluate(candidates, readings, opts)
    unless opts[:preview?], do: UsageFloorGate.record(held, Enum.map(candidates, &UsageFloorGate.label/1), opts)

    case DispatchOrder.select(selection(opts), allowed, readings, opts) do
      {:ok, chosen, ranked} ->
        {:ok, apply_choice(issue, chosen, ranked, false, opts, entries)}

      {:error, :all_exhausted, ranked} ->
        log(issue, nil, ranked)
        {:all_limited, limited_routes(ranked, Enum.reject(entries, &(&1.verdict == :allow)), routes)}
    end
  end

  # A claim parks on every route considered, exhausted and held together; when
  # nothing was ranked or held, the route list itself.
  defp limited_routes(ranked, held, routes) do
    combined = Enum.map(held, & &1.candidate.route) ++ Enum.map(ranked, & &1.candidate.route)

    case Enum.uniq(combined) do
      [] -> routes
      considered -> considered
    end
  end

  # A pin keeps its backend and model; headroom picks the account. It waits when hard
  # limits or the reserve hold every account, but dispatches when only exhausted (#7889).
  defp select_pinned_account(issue, backend, opts) do
    candidates = expand(backend, nil, opts)
    readings = readings(candidates, opts)
    %{allowed: allowed, entries: entries} = CapacityGate.evaluate(candidates, readings, Keyword.put(opts, :pinned, true))

    case if(selection(opts) == "smart", do: SmartDispatch.select(allowed, readings, opts), else: Headroom.select(allowed, readings)) do
      _held when allowed == [] ->
        {:all_limited, [backend]}

      {:ok, chosen, ranked} ->
        {:ok, apply_choice(issue, chosen, ranked, true, opts, entries)}

      {:error, :all_exhausted, ranked} ->
        log(issue, nil, ranked)
        {:ok, %{issue | selected_account: nil, dispatch_selection: selection(nil, ranked, true, entries)}}
    end
  end

  # The backend the rate-limit fallback (or an operator) already chose is a
  # pin. A backend that an earlier headroom choice set is not: the next
  # dispatch of the ticket scores the candidates again (#3960 item 6).
  defp pinned_backend(%Issue{selected_backend: backend, dispatch_selection: nil}, _opts) when is_binary(backend), do: backend
  defp pinned_backend(%Issue{selected_backend: backend, dispatch_selection: %{pinned: true}}, _opts) when is_binary(backend), do: backend

  defp pinned_backend(issue, opts), do: CodingAgent.override_backend(issue, opts)

  defp apply_choice(issue, %{candidate: candidate} = chosen, ranked, pinned?, opts, entries) do
    log(issue, chosen, ranked)

    if chosen.status == :unknown and opts[:preview?] != true do
      UsageReadings.mark_explored(account_backend(candidate.backend), candidate.account || "default", Keyword.get(opts, :now, DateTime.utc_now()))
    end

    issue = %{issue | selected_account: candidate.account, dispatch_selection: selection(chosen, ranked, pinned?, entries)}

    if pinned?,
      do: issue,
      else: %{issue | selected_backend: candidate.backend, selected_model: RoutingValue.routing_model(candidate.route)}
  end

  # Held and deferred candidates follow the ranking with their reason (#7504, #7889).
  defp selection(chosen, ranked, pinned?, entries) do
    candidate = if chosen, do: chosen.candidate, else: %{}
    {floor, other} = CapacityGate.unchosen(entries)

    %{
      policy: "capacity/v1",
      pinned: pinned?,
      backend: candidate[:backend],
      account: candidate[:account],
      route: candidate[:route],
      chosen: chosen && %{route: candidate.route, account: candidate.account, reason: CapacityGate.chosen_reason(candidate, entries, pinned?)},
      summary: Headroom.summary(chosen, ranked) <> UsageFloorGate.held_summary(floor) <> CapacityGate.summary(other),
      candidates: Enum.map(ranked, &CapacityGate.with_verdict(candidate_view(&1), &1.candidate, entries)) ++ CapacityGate.views(floor, other)
    }
  end

  defp candidate_view(%{candidate: candidate} = scored) do
    %{
      name: Headroom.name(candidate),
      backend: candidate.backend,
      account: candidate.account,
      route: candidate.route,
      status: scored.status,
      remaining_percent: scored.remaining && round(scored.remaining * 100),
      binding_window: scored.binding_window,
      source: scored.source,
      age_seconds: scored.age_seconds,
      stale: scored.stale
    }
  end

  defp log(issue, chosen, ranked) do
    Logger.info("headroom_dispatch issue_identifier=#{issue.identifier} " <> Headroom.summary(chosen, ranked))
  end

  @doc """
  Every account a route can reach, as `%{backend:, account:, route:}` candidates.

  `backend_or_route` names the backend to expand; `route` is carried through
  untouched so a selected candidate keeps the route string that produced it.
  """
  @spec expand(String.t(), String.t() | nil, keyword()) :: [map()]
  def expand(backend_or_route, route, opts \\ []) do
    backend = RoutingValue.routing_backend(backend_or_route)
    Enum.map(account_names(backend, opts), &%{backend: backend, account: &1, route: route})
  end

  defp account_names(backend, opts) do
    harness = account_backend(backend)
    configured = opts |> Keyword.get_lazy(:accounts, &configured_accounts/0) |> Map.get(harness, [])
    list_accounts = Keyword.get(opts, :account_list_fun, &Accounts.list/1)

    names =
      if configured != [] and multi_account?(harness, opts) do
        Availability.skip_unavailable(harness, Accounts.usable_names(harness, configured, list_accounts))
      else
        []
      end

    if names == [], do: [nil], else: names
  end

  defp multi_account?(harness, opts) do
    case Keyword.get(opts, :account_capability_fun, &Accounts.capability/1).(harness) do
      {:ok, capability} -> Accounts.supported?(capability)
      _ -> false
    end
  end

  @doc """
  One reading per candidate, keyed by `candidate_key/1`.

  Sources are the availability ledger, the daemon's polled per-account meters,
  and the ledger's usage windows for a backend with one account. Unknown
  candidates keep a `nil` reading.
  """
  @spec readings([map()], keyword()) :: %{optional({String.t(), String.t() | nil}) => Headroom.reading()}
  def readings(candidates, opts) when is_list(candidates) do
    now = Keyword.get(opts, :now, DateTime.utc_now())
    state = ledger_state(opts)
    opts = Keyword.put(opts, :max_reading_age_seconds, max_reading_age_seconds(opts))
    unless opts[:preview?], do: maybe_probe_stale_codex(candidates, state, now, opts)
    meters = account_meters(candidates, now, opts)
    per_backend = candidates |> Enum.uniq_by(&{&1.backend, &1.account}) |> Enum.frequencies_by(& &1.backend)

    Map.new(candidates, fn candidate ->
      reading = reading(candidate, state, meters, per_backend, now, opts)
      explored = UsageReadings.recently_explored?(account_backend(candidate.backend), candidate.account || "default", now)
      reading = if explored, do: Map.put(reading || %{}, :explored, true), else: reading
      {Headroom.key(candidate), reading}
    end)
  end

  defp reading(%{backend: backend, account: account}, state, meters, per_backend, now, opts) do
    meter = Map.get(meters, {account_backend(backend), account || "default"})
    shared? = account != nil and shared_codex_ledger?(backend, opts)
    available? = ModelAvailability.available?(backend, state: state, now: now, path: Keyword.get_lazy(opts, :path, &ModelAvailability.path/0))

    cond do
      ledger_holds?(available?, shared?, meter, state) -> %{limited: true, source: "ledger"}
      meter -> meter
      not shared? and Map.get(per_backend, backend) == 1 -> backend_reading(backend, Keyword.merge(opts, state: state, now: now))
      true -> nil
    end
  end

  defp ledger_holds?(available?, shared?, meter, state), do: not available? and not (shared? and newer_than_limit?(meter, state))

  # The ledger is per backend: with two Codex accounts it describes neither one.
  defp shared_codex_ledger?(backend, opts),
    do: ModelAvailability.backend_key(backend) == "codex" and length(Keyword.get(opts, :account_list_fun, &Accounts.list/1).("codex")) > 1

  defp newer_than_limit?(%{observed_at: %DateTime{} = observed_at} = meter, state) do
    limited_at = parse_time(get_in(state, ["backends", "codex", "limited_observed_at"]))

    not Map.get(meter, :stale, false) and not ModelAvailability.auth_rejected?("codex", state: state) and
      limited_at != nil and DateTime.compare(observed_at, limited_at) == :gt
  end

  defp newer_than_limit?(_meter, _state), do: false

  defp account_meters(candidates, now, opts) do
    snapshot = Keyword.get(opts, :usage_snapshot, &UsageReadings.snapshot/2)

    candidates
    |> Enum.group_by(&account_backend(&1.backend), &(&1.account || "default"))
    |> Enum.flat_map(fn {harness, names} ->
      for {name, entry} <- snapshot.(harness, names), reading = meter_reading(entry, now, opts), do: {{harness, name}, reading}
    end)
    |> Map.new()
  end

  defp meter_reading(%{reading: %{windows: windows}} = entry, now, opts) when is_list(windows) do
    used = for %{window: window, used_percent: percent} when window in ["five_hour", "seven_day", "monthly"] and is_number(percent) <- windows, into: %{}, do: {window, percent}
    resets = for %{window: window, resets_at: %DateTime{} = at} <- windows, Map.has_key?(used, window), into: %{}, do: {window, at}
    if used == %{}, do: nil, else: with_age(%{windows: used, resets: resets, source: "meter"}, parse_time(entry[:observed_at]), now, opts)
  end

  defp meter_reading(_entry, _now, _opts), do: nil

  # A reading with no observation time cannot be shown as current.
  defp with_age(reading, nil, _now, _opts), do: Map.put(reading, :stale, true)

  defp with_age(reading, %DateTime{} = observed_at, now, opts) do
    age = max(DateTime.diff(now, observed_at, :second), 0)
    reading = Map.merge(reading, %{age_seconds: age, observed_at: observed_at})
    if age > max_reading_age_seconds(opts), do: Map.put(reading, :stale, true), else: reading
  end

  defp maybe_probe_stale_codex(candidates, state, now, opts) do
    path = Keyword.get_lazy(opts, :path, &ModelAvailability.path/0)

    codex_candidate? = Enum.any?(candidates, &(ModelAvailability.backend_key(&1.backend) == "codex"))

    if codex_candidate? and stale_codex_reading?(state, now, opts) do
      probe_opts = [path: path, now: now]
      ModelAvailability.schedule_retry("codex", now, path: path)
      schedule_probe("codex", probe_opts, opts)
    end
  end

  defp stale_codex_reading?(state, now, opts) do
    entry = get_in(state, ["backends", "codex"]) || %{}

    retry_due?(entry, now) and
      case parse_time(Map.get(entry, "observed_at")) do
        %DateTime{} = observed_at -> DateTime.diff(now, observed_at, :second) > max_reading_age_seconds(opts)
        nil -> true
      end
  end

  defp retry_due?(entry, now) do
    case parse_time(Map.get(entry, "retry_scheduled_at")) do
      %DateTime{} = retry_at -> DateTime.compare(now, retry_at) != :lt
      nil -> true
    end
  end

  defp schedule_probe(backend, probe_opts, opts) do
    probe_fun = Keyword.get(opts, :probe_fun, &CodexProber.probe_async/2)
    probe_fun.(backend, probe_opts)
  end

  defp parse_time(%DateTime{} = value), do: value

  defp parse_time(value) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, time, _offset} -> time
      _ -> nil
    end
  end

  defp parse_time(_value), do: nil

  defp window_used(%{"used" => used, "limit" => limit} = window, now) when is_number(used) and is_number(limit) and limit > 0 do
    if reset_passed?(Map.get(window, "reset_at"), now), do: nil, else: used / limit * 100
  end

  defp window_used(_window, _now), do: nil

  defp ledger_reset(%{"reset_at" => value}) when is_integer(value), do: DateTime.from_unix!(value)
  defp ledger_reset(%{"reset_at" => value}), do: parse_time(value)
  defp ledger_reset(_window), do: nil

  defp reset_passed?(nil, _now), do: false
  defp reset_passed?(value, now) when is_integer(value), do: value <= DateTime.to_unix(now)

  defp reset_passed?(value, now) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, reset_at, _offset} -> DateTime.compare(reset_at, now) != :gt
      _ -> false
    end
  end

  defp reset_passed?(_value, _now), do: false

  defp ledger_state(opts) do
    Keyword.get_lazy(opts, :state, fn -> ModelAvailability.load(Keyword.get_lazy(opts, :path, &ModelAvailability.path/0)) end)
  rescue
    _ -> %{"backends" => %{}}
  end

  defp account_backend("claude-repl"), do: "claude"
  defp account_backend(backend), do: backend

  @doc "The effective `agent.account_selection` (`:account_selection` overrides it)."
  @spec selection_policy(keyword()) :: String.t() | nil
  def selection_policy(opts \\ []), do: selection(opts)

  @doc "`DispatchOrder.fleet_candidates/2`, for the capacity view."
  @spec dispatch_candidates([String.t()], keyword()) :: [map()]
  defdelegate dispatch_candidates(routes, opts), to: DispatchOrder, as: :fleet_candidates

  @doc "`DispatchOrder.select/4`, for the capacity view."
  @spec dispatch_order(String.t() | nil, [map()], map(), keyword()) :: {:ok, map(), [map()]} | {:error, :all_exhausted, [map()]}
  defdelegate dispatch_order(policy, allowed, readings, opts), to: DispatchOrder, as: :select

  defp selection(opts), do: Keyword.get_lazy(opts, :account_selection, &configured_selection/0)

  defp configured_selection do
    Config.settings!().agent.account_selection
  rescue
    _ -> nil
  end

  defp configured_max_age, do: UsageReadings.max_reading_age_seconds()

  defp configured_accounts do
    Config.settings!().agent.accounts || %{}
  rescue
    _ -> %{}
  end

  defp configured_routing_candidates do
    agent = Config.settings!().agent
    single = Map.new(agent.routing || %{}, fn {level, value} -> {level, List.wrap(value)} end)
    Map.merge(single, Map.get(agent, :routing_candidates) || %{})
  rescue
    _ -> %{}
  end
end
