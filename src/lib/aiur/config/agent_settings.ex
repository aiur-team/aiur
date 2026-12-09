defmodule Aiur.Config.AgentSettings do
  @moduledoc false

  alias Aiur.Config.BackendCatalog
  alias Aiur.Config.RoutingValue
  alias Aiur.Config.Schema

  @doc """
  Ordered dispatch preference, as **routes** — each entry is a
  `Aiur.Config.RoutingValue` (`backend[:model[:effort]][+remote]`), so
  `"openrouter:anthropic/claude-sonnet-5"` and a bare `"claude"` are both
  valid members and one model reachable two ways may appear twice. Empty means
  the deprecated `agent.kind`/`agent.switch_model_on_ratelimit` fields apply.

  Callers that need only the backend must map through
  `agent_priority_backends/0` (or `RoutingValue.routing_backend/1`); anything
  comparing a member against `known_backends()` directly will silently drop
  every route that names a model.
  """
  @spec agent_priority() :: [String.t()]
  def agent_priority, do: agent_priority(Aiur.Config.settings!())

  @doc false
  @spec agent_priority(Schema.t()) :: [String.t()]
  def agent_priority(settings), do: settings.agent.priority || []

  @doc """
  Whether dispatch should route away from a route that is currently inside a
  provider's peak-pricing window, falling through to the next `agent.priority`
  entry. Defaults to `true`.

  When the window cannot be determined, routing never reroutes (it fails toward
  not rerouting). `false` means "ignore pricing windows entirely and use
  `agent.priority` exactly as written"; it never changes how spend is
  *reported*. See `Aiur.Config.Schema.PricingPolicy`.
  """
  @spec avoid_peak_pricing?() :: boolean()
  def avoid_peak_pricing? do
    avoid_peak_pricing_value(Aiur.Config.settings!())
  end

  @doc """
  The effective `avoid_peak_pricing` value for already-parsed settings.

  Defaults to `true` when the pricing policy is absent: the knob is opt-out,
  not opt-in, so an operator who never touches it gets the conservative
  peak-avoiding behaviour. The pure form is what the routing policy reads
  through, so the default is asserted directly rather than only through a live
  config read.
  """
  @spec avoid_peak_pricing_value(term()) :: boolean()
  def avoid_peak_pricing_value(settings) do
    case settings do
      %{agent: %{pricing_policy: %{avoid_peak_pricing: value}}} when is_boolean(value) -> value
      _ -> true
    end
  end

  @doc "The backends named by `agent_priority/0`, in order, with the model segment stripped and duplicates collapsed."
  @spec agent_priority_backends() :: [String.t()]
  def agent_priority_backends, do: agent_priority_backends(Aiur.Config.settings!())

  @doc false
  @spec agent_priority_backends(Schema.t()) :: [String.t()]
  def agent_priority_backends(settings),
    do: settings |> agent_priority() |> Enum.map(&RoutingValue.routing_backend/1) |> Enum.reject(&is_nil/1) |> Enum.uniq()

  @doc "Default backend: the backend of the first `agent.priority` route when present, else the deprecated `agent.kind` field."
  @spec agent_kind() :: String.t() | BackendCatalog.unavailable()
  def agent_kind do
    with {:ok, _catalog} <- BackendCatalog.impl() do
      case agent_priority_backends() do
        [primary | _] -> primary
        [] -> Aiur.Config.settings!().agent.kind || BackendCatalog.default_backend()
      end
    end
  end

  @doc "Raw settings for a registry-named backend, or an empty map when absent."
  @spec backend_config(String.t()) :: map()
  def backend_config(backend) when is_binary(backend) do
    agent_backend_configs()
    |> Map.get(backend, %{})
  end

  @doc """
  Raw settings for all registry-named backends, with the backend of each
  `agent.priority` route marked enabled so naming a route makes its backend
  dispatchable. Keyed by backend, never by route: several routes may share one
  backend (`openrouter:a` and `openrouter:b`) and they configure one transport.
  """
  @spec agent_backend_configs() :: map()
  def agent_backend_configs, do: agent_backend_configs(Aiur.Config.settings!())

  @doc false
  @spec agent_backend_configs(Schema.t()) :: map()
  def agent_backend_configs(settings) do
    Enum.reduce(agent_priority_backends(settings), settings.agent.backend_configs || %{}, fn backend, acc ->
      Map.update(acc, backend, %{"enabled" => true}, &Map.put(&1, "enabled", true))
    end)
  end

  @spec agent_routing() :: %{pos_integer() => String.t()}
  def agent_routing do
    Aiur.Config.settings!().agent.routing || %{}
  end

  @doc """
  Every routing level's full route list, merging the single-string
  `agent.routing` table with the `agent.routing_candidates` lists validation
  derives from it. One route per level stays a one-route list; an empty config
  yields an empty map.
  """
  @spec agent_routing_candidates() :: %{optional(pos_integer()) => [String.t()]}
  def agent_routing_candidates do
    agent = Aiur.Config.settings!().agent
    single = Map.new(agent.routing || %{}, fn {level, value} -> {level, List.wrap(value)} end)
    Map.merge(single, Map.get(agent, :routing_candidates) || %{})
  end

  @doc """
  Claim-time fallback order: `agent.priority` when present, else the deprecated
  `agent.switch_model_on_ratelimit` field. Returns **routes**, not backends —
  selection consumes the model segment, so stripping it here would collapse
  `[claude, "openrouter:anthropic/claude-sonnet-5"]` into one candidate and
  erase the fallback the operator wrote.
  """
  @spec switch_model_on_ratelimit() :: [String.t()]
  def switch_model_on_ratelimit do
    case agent_priority() do
      [] -> Aiur.Config.settings!().agent.switch_model_on_ratelimit || []
      priority -> priority
    end
  end

  @doc """
  The registered backend the automatic usage-limit fallback reroutes *to*
  (`Aiur.Orchestrator.RateLimitFallback`) when an already-running agent on
  `rate_limit_primary_backend/0` hits `usage_limit_exhausted`, or `nil` when
  disabled. When `agent.priority` is set, this is the first eligible fallback
  target after the primary; otherwise it reads the deprecated
  `agent.rate_limit_fallback` field (`""` disables).
  """
  @spec rate_limit_fallback_backend() :: String.t() | nil | BackendCatalog.unavailable()
  def rate_limit_fallback_backend do
    with {:ok, _catalog} <- BackendCatalog.impl() do
      rate_limit_fallback_backend(Aiur.Config.settings!(), BackendCatalog.rate_limit_fallback_targets())
    end
  end

  @doc false
  @spec rate_limit_fallback_backend(Schema.t(), [String.t()]) :: String.t() | nil
  def rate_limit_fallback_backend(settings, fallback_targets) when is_list(fallback_targets) do
    case agent_priority_backends(settings) do
      [_primary | rest] -> Enum.find(rest, &(&1 in fallback_targets))
      [] -> legacy_rate_limit_fallback(settings)
    end
  end

  defp legacy_rate_limit_fallback(settings) do
    case settings.agent.rate_limit_fallback do
      backend when is_binary(backend) and backend != "" -> backend
      _ -> nil
    end
  end

  @doc """
  The registered backend the usage-limit fallback reroutes *from* — the pair's
  primary. Only an already-running agent on this backend that hits
  `usage_limit_exhausted` is eligible for the reroute to
  `rate_limit_fallback_backend/0`. When `agent.priority` is set this is its
  first entry; otherwise it reads the deprecated `agent.rate_limit_primary`.
  """
  @spec rate_limit_primary_backend() :: String.t()
  def rate_limit_primary_backend do
    case agent_priority_backends() do
      [primary | _] -> primary
      [] -> Aiur.Config.settings!().agent.rate_limit_primary
    end
  end

  @doc """
  Setting #2: whether dispatched agents attach a `claude remote-control`
  session. Orthogonal to `agent_kind/0` and only meaningful for an
  RC-capable backend. The default lives in `Config.Schema` so flipping to
  always-remote is a one-line change there.
  """
  @spec agent_remote_control?() :: boolean()
  def agent_remote_control? do
    Aiur.Config.settings!().agent.remote_control || false
  end

  @doc """
  Lifetime cap on (re)dispatches for a single ticket, or 0 when disabled.
  """
  @spec agent_max_dispatches_per_ticket() :: non_neg_integer()
  def agent_max_dispatches_per_ticket do
    case Aiur.Config.settings() do
      {:ok, settings} -> Map.get(settings.agent, :max_dispatches_per_ticket) || 0
      _ -> 0
    end
  end

  @doc """
  Whether a recycled re-dispatch that could not resume its thread gets
  continuation guidance instead of the cold-start prompt. Defaults to true so
  a non-resumable backend switch picks up the shared workspace without claiming
  cross-backend conversation continuity.
  """
  @spec agent_prior_work_continuation?() :: boolean()
  def agent_prior_work_continuation? do
    case Aiur.Config.settings() do
      # Map.get, not dot access, so a config cached before this field existed
      # uses the current default rather than raising after a schema upgrade.
      {:ok, settings} -> Map.get(settings.agent, :prior_work_continuation, true)
      _ -> true
    end
  end

  @doc """
  Per-complexity-level guidance strings, keyed by complexity level.
  Appended to the end of the rendered prompt for an issue carrying the
  matching `complexity:<n>` label. Returns `%{}` when unset or the config
  cannot be loaded, so prompt building never fails on this lookup.
  """
  @spec agent_complexity_prompts() :: %{pos_integer() => String.t()}
  def agent_complexity_prompts do
    case Aiur.Config.settings() do
      {:ok, settings} -> settings.agent.complexity_prompts || %{}
      _ -> %{}
    end
  end

  @doc """
  Per-complexity turn-cap map, keyed by complexity level. `%{}` when unset.
  """
  @spec agent_max_turns_by_complexity() :: %{pos_integer() => pos_integer()}
  def agent_max_turns_by_complexity do
    case Aiur.Config.settings() do
      # Map.get (not dot access) so a config cached before this field existed
      # returns %{} rather than raising KeyError after a schema upgrade.
      {:ok, settings} -> Map.get(settings.agent, :max_turns_by_complexity) || %{}
      _ -> %{}
    end
  end

  @doc """
  The `agent.skills` mapping: which skills a worker loads first, keyed by lane,
  owning feature, epic, label and complexity. Returns the empty mapping when
  unset or when the config cannot be loaded, so prompt building never fails on
  this lookup. Read per call, so an edit takes effect on the next dispatch.
  """
  @spec agent_skills() :: map()
  def agent_skills do
    case Aiur.Config.settings() do
      # Map.get (not dot access) so a config cached before this field existed
      # returns %{} rather than raising KeyError after a schema upgrade.
      {:ok, settings} -> Map.get(settings.agent, :skills) || %{}
      _ -> %{}
    end
  end

  @doc """
  Resolved alert sound settings (`enabled`, `use_os_default_sounds`,
  `sound_dir`, `alerts_file`). Returns the non-raising `{:ok, _} | {:error, _}`
  so `Aiur.Alerts` can fall back to safe defaults rather than crashing a turn
  when no workflow config is loaded (early boot, tests).
  """
  @spec alerts_settings() :: {:ok, Schema.Alerts.t()} | {:error, term()}
  def alerts_settings do
    with {:ok, settings} <- Aiur.Config.settings(), do: {:ok, settings.alerts}
  end

  @doc """
  First Executor takeover advisory threshold in hours, or `0` when disabled.
  A nonterminal ticket first emits an advisory alert once its convergence age
  reaches this value.
  """
  @spec executor_takeover_first_alert_hours() :: non_neg_integer()
  def executor_takeover_first_alert_hours do
    Aiur.Config.settings!().executor_takeover_first_alert_hours
  end

  @doc "Minutes one agent turn may run before the convergence directive; `0` disables."
  @spec turn_wall_time_cap_minutes() :: non_neg_integer()
  def turn_wall_time_cap_minutes, do: Aiur.Config.settings!().turn_wall_time_cap_minutes

  @doc "Stale-draft nudge minutes keyed by priority string."
  @spec stale_draft_nudge_minutes() :: %{String.t() => pos_integer()}
  def stale_draft_nudge_minutes, do: Aiur.Config.settings!().stale_draft_nudge_minutes

  @doc "Cancelled CI runs on one PR that trigger the stop-pushing directive; `0` disables."
  @spec ci_cancel_guard_threshold() :: non_neg_integer()
  def ci_cancel_guard_threshold, do: Aiur.Config.settings!().ci_cancel_guard_threshold

  @doc """
  Repeated Executor takeover advisory cadence in hours, or `0` when disabled.
  After the first advisory, the monitor re-alerts at most this often while the
  ticket remains nonterminal and unresolved.
  """
  @spec executor_takeover_continuous_alert_hours() :: non_neg_integer()
  def executor_takeover_continuous_alert_hours do
    Aiur.Config.settings!().executor_takeover_continuous_alert_hours
  end

  @spec max_retry_attempts() :: pos_integer()
  def max_retry_attempts do
    Aiur.Config.settings!().agent.max_retry_attempts
  end

  @spec max_retry_backoff_ms() :: pos_integer()
  def max_retry_backoff_ms do
    Aiur.Config.settings!().agent.max_retry_backoff_ms
  end

  @spec codex_thrash_max_per_window() :: pos_integer()
  def codex_thrash_max_per_window do
    Aiur.Config.settings!().agent.codex.thrash_max_per_window
  end

  @spec codex_thrash_window_seconds() :: pos_integer()
  def codex_thrash_window_seconds do
    Aiur.Config.settings!().agent.codex.thrash_window_seconds
  end

  @spec agent_max_turns() :: pos_integer() | nil
  def agent_max_turns do
    Aiur.Config.settings!().agent.max_turns
  end

  @doc """
  How many consecutive no-op continuation turns a run may take before
  `Aiur.AgentRunner.TurnLoop` stops it and raises a needs-attention alert
  (#2806). `nil` / 0 disables the bound. Reads as uncapped when the settings
  cannot be loaded at all, so a config fault cannot invent a cap.
  """
  @spec agent_max_consecutive_noop_turns() :: pos_integer() | nil
  def agent_max_consecutive_noop_turns do
    case Aiur.Config.settings() do
      {:ok, settings} -> Map.get(settings.agent, :max_consecutive_noop_turns)
      _unavailable -> nil
    end
  end

  @spec agent_turn_timeout_ms() :: pos_integer()
  def agent_turn_timeout_ms do
    Aiur.Config.settings!().agent.turn_timeout_ms
  end

  @spec agent_read_timeout_ms() :: pos_integer()
  def agent_read_timeout_ms do
    Aiur.Config.settings!().agent.codex.read_timeout_ms
  end

  @spec agent_stall_timeout_ms() :: non_neg_integer()
  def agent_stall_timeout_ms do
    Aiur.Config.settings!().agent.stall_timeout_ms
  end

  @spec max_agent_duration_minutes() :: non_neg_integer()
  def max_agent_duration_minutes do
    Aiur.Config.settings!().agent.max_agent_duration_minutes
  end

  @doc "Minutes before a CI-wait agent is re-woken for one recovery check."
  @spec ci_wait_rewake_minutes() :: pos_integer()
  def ci_wait_rewake_minutes do
    Aiur.Config.settings!().agent.ci_wait_rewake_minutes
  end

  @doc "Minutes before a green, unreviewed ready PR is re-raised to the Executor."
  @spec unreviewed_pr_age_limit_minutes() :: pos_integer()
  def unreviewed_pr_age_limit_minutes do
    Aiur.Config.settings!().agent.unreviewed_pr_age_limit_minutes
  end

  @doc "Whether automatic CI recovery reruns are enabled."
  @spec ci_recovery_enabled?() :: boolean()
  def ci_recovery_enabled?, do: Aiur.Config.settings!().agent.ci_recovery_enabled

  @doc "Whether a failed CI verdict sends the ticket to rework."
  @spec ci_failed_rework?() :: boolean()
  def ci_failed_rework?, do: Aiur.Config.settings!().agent.ci_failed_rework

  @doc "Maximum CI recovery reruns admitted from one CI poll."
  @spec ci_recovery_max_per_poll() :: pos_integer()
  def ci_recovery_max_per_poll, do: Aiur.Config.settings!().agent.ci_recovery_max_per_poll

  @doc "Maximum CI recovery reruns admitted in one rolling hour."
  @spec ci_recovery_max_per_hour() :: pos_integer()
  def ci_recovery_max_per_hour, do: Aiur.Config.settings!().agent.ci_recovery_max_per_hour

  @default_usage_floor_percent 5

  @doc """
  The remaining-usage floor dispatch applies to every route
  (`agent.usage_floor_percent`, #7504). A backend or account whose freshest
  reading shows this percentage or less left in any rate window is skipped at
  dispatch. `0` disables the floor, and a config that cannot be read falls back
  to the documented default of `5`.
  """
  @spec usage_floor_percent() :: non_neg_integer()
  def usage_floor_percent, do: usage_floor_percent(Aiur.Config.settings!())

  @doc false
  @spec usage_floor_percent(Schema.t() | term()) :: non_neg_integer()
  def usage_floor_percent(%{agent: agent}) when is_map(agent) do
    case Map.get(agent, :usage_floor_percent) do
      percent when is_integer(percent) -> clamp_usage_floor(percent)
      _absent -> @default_usage_floor_percent
    end
  end

  def usage_floor_percent(_settings), do: @default_usage_floor_percent

  @doc """
  The floor that applies to one backend: `agent.usage_floor_percent`, unless
  `agent.backend_configs.<backend>.usage_floor_percent` overrides it. A `nil`
  backend (one implicit account) uses the global floor.
  """
  # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
  # @config-reference config-configuration-agent-01 agent.backend_configs.<backend>.usage_floor_percent | integer | `agent.usage_floor_percent` | Overrides the remaining-usage floor for this backend only, so one login can rest earlier or later than the others. `0` disables the floor for this backend. See [Usage floor](/concepts/headroom-dispatch#usage-floor). |
  @spec usage_floor_percent_for(String.t() | nil) :: non_neg_integer()
  def usage_floor_percent_for(nil), do: usage_floor_percent()

  def usage_floor_percent_for(backend) when is_binary(backend),
    do: usage_floor_percent_for(Aiur.Config.settings!(), backend)

  @doc false
  @spec usage_floor_percent_for(Schema.t() | term(), String.t() | nil) :: non_neg_integer()
  def usage_floor_percent_for(settings, nil), do: usage_floor_percent(settings)

  def usage_floor_percent_for(settings, backend) when is_binary(backend),
    do: backend_usage_floor_percent(settings, backend)

  defp backend_usage_floor_percent(settings, backend) do
    case backend_usage_floor_override(settings, backend) do
      percent when is_integer(percent) -> clamp_usage_floor(percent)
      _absent -> usage_floor_percent(settings)
    end
  end

  # `backend_configs` is a plain map of operator-written keys, so the override
  # is read from either key type: a YAML load produces binaries, while an
  # in-process struct (and tests) may use atoms.
  defp backend_usage_floor_override(settings, backend) do
    case Map.get(agent_backend_configs(settings), backend) do
      config when is_map(config) -> Map.get(config, "usage_floor_percent", Map.get(config, :usage_floor_percent))
      _absent -> nil
    end
  end

  defp clamp_usage_floor(percent), do: percent |> max(0) |> min(100)
end
