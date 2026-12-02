defmodule Aiur.Config.Paths do
  @moduledoc """
  Canonical path helpers for per-issue and repo-scoped state. Persistent state
  belongs under runtime_state_dir/0 or decision_state_dir/0; log_root_dir/0
  belongs to one launch. repo_name/0 and sanitize/1 keep tracker identifiers
  within filesystem boundaries.
  """

  alias Aiur.{Config.VoiceConversationPaths, PathSafety}
  @repo_cache_sidecars [".aiur-hex", ".aiur-mix", ".aiur-npm-cache"]

  @doc "Root for durable daemon state; `AIUR_STATE_DIR` replaces `~/.aiur`."
  @spec state_root() :: Path.t()
  def state_root do
    case Process.get({__MODULE__, :state_root_override}) do
      path when is_binary(path) and path != "" -> Path.expand(path)
      _ -> state_root(System.get_env())
    end
  end

  @spec state_root(map()) :: Path.t()
  def state_root(env) when is_map(env) do
    case env["AIUR_STATE_DIR"] do
      path when is_binary(path) and path != "" -> Path.expand(path)
      _ -> Path.join(env["HOME"] || System.user_home!(), ".aiur")
    end
  end

  @spec dashboard_secret_root() :: Path.t()
  def dashboard_secret_root do
    Application.get_env(:aiur, :dashboard_secret_root, state_root())
  end

  @doc "Per-instance Stream Deck preferences; independent of the current launch."
  @spec streamdeck_settings_path(String.t()) :: Path.t()
  def streamdeck_settings_path(instance_key) do
    Path.join([dashboard_secret_root(), "instances", sanitize(instance_key), "streamdeck-settings.json"])
  end

  @doc "Returns the per-launch log directory, defaulting to `<cwd>/log`; it does not survive a restart."
  @spec log_root_dir() :: Path.t()
  def log_root_dir do
    case Application.get_env(:aiur, :log_file) do
      path when is_binary(path) -> Path.dirname(path)
      _ -> Path.join(File.cwd!(), "log")
    end
  end

  @doc """
  Resolves the owner-only Decision state directory. An explicit
  `Application` env override wins and skips validation below — it is a
  trusted, explicit value. Otherwise the directory is built from
  `AIUR_BG_STATE_DIR`, the `AIUR_INSTANCE_KEY` (already a truncated
  sha256 of the launcher-resolved project root — see
  `aiur-engine.sh`'s `aiur_instance_key`), and the tracker project
  identity.

  Fails closed instead of sharing state across instances or projects: an
  empty `AIUR_INSTANCE_KEY` (the explicit shared-identity
  override `aiur-engine.sh` still honors) or an unavailable/default
  project identity would leave `repo_name/0`'s last-path-segment
  fallback as the only discriminator, which collapses when two
  projects share a directory name. The resolved path is also
  canonicalized and asserted to stay beneath the configured root (the
  `Aiur.PathSafety` / `Aiur.Workspace.Layout` root-containment
  precedent), so a stray `.`/`..` component cannot escape the leaf.
  """
  @spec decision_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def decision_state_dir do
    case Aiur.TestRunState.decision_state_override(Application.get_env(:aiur, :decision_state_dir)) do
      {:ok, path} -> {:ok, path}
      :resolve -> resolve_decision_state_dir()
      {:error, reason} -> {:error, reason}
    end
  end

  @doc "Resolves owner-only conversations beneath the decision state root; :conversation_state_dir overrides it."
  @spec conversation_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def conversation_state_dir do
    case Application.get_env(:aiur, :conversation_state_dir) do
      path when is_binary(path) and path != "" -> {:ok, path}
      _ -> with {:ok, root} <- decision_state_dir(), do: {:ok, Path.join(root, "conversations")}
    end
  end

  @spec voice_conversation_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def voice_conversation_state_dir, do: VoiceConversationPaths.voice_conversation_state_dir()
  @doc "Resolves the build queue directory beneath the instance- and project-qualified state root."
  @spec build_queue_dir() :: {:ok, Path.t()} | {:error, atom()}
  def build_queue_dir do
    with {:ok, root} <- Aiur.Project.state_dir() do
      {:ok, Path.join(root, "build-queue")}
    end
  end

  @doc """
  Resolves the daemon-private current-run membership state directory.

  Membership recovery is deliberately isolated beneath its own leaf so it
  cannot be mistaken for, or replayed as, decision state. It shares the
  same instance- and repository-qualified root selection as other daemon
  private state.
  """
  @spec current_run_membership_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def current_run_membership_state_dir do
    case Application.get_env(:aiur, :current_run_membership_state_dir) do
      path when is_binary(path) and path != "" ->
        {:ok, path}

      _ ->
        with {:ok, root} <- decision_state_dir() do
          {:ok, Path.join(root, "current-run-membership")}
        end
    end
  end

  @doc "Resolves the daemon-private outbound event delivery queue directory."
  @spec outbound_events_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def outbound_events_state_dir do
    case Application.get_env(:aiur, :outbound_events_state_dir) do
      path when is_binary(path) and path != "" -> {:ok, path}
      _ -> with {:ok, root} <- decision_state_dir(), do: {:ok, Path.join(root, "outbound-events")}
    end
  end

  @doc "Resolves the daemon-private remote-write replay store directory."
  @spec control_replay_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def control_replay_state_dir do
    case Application.get_env(:aiur, :control_replay_state_dir) do
      path when is_binary(path) and path != "" -> {:ok, path}
      _ -> with {:ok, root} <- decision_state_dir(), do: {:ok, Path.join(root, "control-replay")}
    end
  end

  @doc "Resolves daemon-private retained-progress state beneath the decision root."
  @spec progress_retention_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def progress_retention_state_dir do
    case Application.get_env(:aiur, :progress_retention_state_dir) do
      path when is_binary(path) and path != "" ->
        {:ok, path}

      _ ->
        with {:ok, root} <- decision_state_dir() do
          {:ok, Path.join(root, "progress-retention")}
        end
    end
  end

  @spec history_backfill_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def history_backfill_state_dir do
    case Application.get_env(:aiur, :history_backfill_state_dir) do
      path when is_binary(path) and path != "" -> {:ok, path}
      _ -> with {:ok, root} <- decision_state_dir(), do: {:ok, Path.join(root, "history-backfill")}
    end
  end

  @doc "Resolves the durable estimate overrides beneath the decision state root."
  @spec build_estimates_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def build_estimates_state_dir do
    case Application.get_env(:aiur, :build_estimates_state_dir) do
      path when is_binary(path) and path != "" -> {:ok, path}
      _ -> with {:ok, root} <- decision_state_dir(), do: {:ok, Path.join(root, "build-estimates")}
    end
  end

  @doc "Resolves the durable feature registry beneath the decision state root."
  @spec build_features_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def build_features_state_dir do
    case Application.get_env(:aiur, :build_features_state_dir) do
      path when is_binary(path) and path != "" -> {:ok, path}
      _ -> with {:ok, root} <- Aiur.Project.state_dir(), do: {:ok, Path.join(root, "build-features")}
    end
  end

  @doc "Resolves the durable local epic override journal directory."
  @spec epic_overrides_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def epic_overrides_state_dir do
    case Application.get_env(:aiur, :epic_overrides_state_dir) do
      path when is_binary(path) and path != "" -> {:ok, path}
      _ -> with {:ok, root} <- Aiur.Project.state_dir(), do: {:ok, Path.join(root, "epic-overrides")}
    end
  end

  @doc "Resolves the durable history leaf, separate from decision and membership state."
  @spec build_history_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def build_history_state_dir do
    case Application.get_env(:aiur, :build_history_state_dir) do
      path when is_binary(path) and path != "" ->
        {:ok, path}

      _ ->
        with {:ok, root} <- decision_state_dir() do
          {:ok, Path.join(root, "build-history")}
        end
    end
  end

  @doc """
  Resolves the daemon-private canonical usage-ledger state directory.

  It deliberately uses a separate leaf from decision and membership state so
  raw accounting evidence can never be replayed by either subsystem.
  """
  @spec usage_ledger_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def usage_ledger_state_dir do
    case Application.get_env(:aiur, :usage_ledger_state_dir) do
      path when is_binary(path) and path != "" ->
        {:ok, path}

      _ ->
        with {:ok, root} <- decision_state_dir() do
          {:ok, Path.join(root, "usage-ledger")}
        end
    end
  end

  @doc """
  Resolves the daemon-private usage-aggregate projection state directory.

  The crash-safe aggregate/query projection owns its own leaf so its
  reproducible checkpoint can never be mistaken for, or replayed as, the
  canonical usage ledger (whose deltas remain the only source of truth).
  """
  @spec usage_aggregate_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def usage_aggregate_state_dir do
    case Application.get_env(:aiur, :usage_aggregate_state_dir) do
      path when is_binary(path) and path != "" ->
        {:ok, path}

      _ ->
        with {:ok, root} <- decision_state_dir() do
          {:ok, Path.join(root, "usage-aggregate")}
        end
    end
  end

  @doc """
  Resolves the daemon-private usage-compaction state directory.

  Retention/compaction owns its own leaf holding dimension-preserving
  compacted aggregate blocks and the destructive-phase manifest. It is kept
  distinct from the ledger and aggregate leaves so a compacted block can never
  be replayed as raw ledger authority nor mistaken for the live projection
  checkpoint.
  """
  @spec usage_compaction_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def usage_compaction_state_dir do
    case Application.get_env(:aiur, :usage_compaction_state_dir) do
      path when is_binary(path) and path != "" ->
        {:ok, path}

      _ ->
        with {:ok, root} <- decision_state_dir() do
          {:ok, Path.join(root, "usage-compaction")}
        end
    end
  end

  @doc "Resolves the daemon-private per-issue native thread-compaction outcome directory."
  @spec agent_compaction_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def agent_compaction_state_dir do
    case Application.get_env(:aiur, :agent_compaction_state_dir) do
      path when is_binary(path) and path != "" ->
        {:ok, path}

      _ ->
        with {:ok, root} <- runtime_state_dir() do
          {:ok, Path.join(root, "agent-compaction")}
        end
    end
  end

  @doc """
  Resolves the daemon-private Executor takeover-alert state directory.

  The takeover-alert monitor persists per-ticket convergence anchors and alert
  cadence across daemon restarts (worker recycling must not reset the clock),
  so it owns a dedicated leaf beneath the same instance- and repository-
  qualified root as other daemon-private state.
  """
  @spec takeover_alert_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def takeover_alert_state_dir do
    case Application.get_env(:aiur, :takeover_alert_state_dir) do
      path when is_binary(path) and path != "" ->
        {:ok, path}

      _ ->
        with {:ok, root} <- decision_state_dir() do
          {:ok, Path.join(root, "executor-takeover-alerts")}
        end
    end
  end

  @doc """
  Resolves the daemon-private prepaid-balance baseline state directory.

  The OpenAI-compatible balance baseline (`balance-baseline.json`) is
  daemon-private runtime state: it records the first-observed prepaid balance
  used to derive an honest spend percentage. It lives under the same
  instance- and repository-qualified root as other daemon-private state so a
  read-only (or repo-checked-in) `.aiur/` config directory can never pollute
  VCS or block the probe's write.
  """
  @spec balance_baseline_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def balance_baseline_state_dir do
    case Application.get_env(:aiur, :balance_baseline_state_dir) do
      path when is_binary(path) and path != "" ->
        {:ok, path}

      _ ->
        with {:ok, root} <- decision_state_dir() do
          {:ok, Path.join(root, "balance-baselines")}
        end
    end
  end

  @doc """
  Resolves the daemon heartbeat file path.

  The heartbeat file is written on daemon startup and refreshed periodically
  to allow the Executor to detect daemon downtime. It lives in the executor-
  scoped state directory alongside other per-repository state files.
  """
  @spec daemon_heartbeat_path() :: {:ok, Path.t()} | {:error, atom()}
  def daemon_heartbeat_path do
    with {:ok, root} <- decision_state_dir() do
      {:ok, Path.join([root, "executor", "#{repo_name()}.daemon-heartbeat"])}
    end
  end

  @doc """
  Resolves the daemon-private runtime state directory.

  Runtime state is what the daemon reads back after a restart: the event-ID
  high-water mark, per-ticket event subscriptions, agent session resume handles
  and the project alert ledger. `log_root_dir/0` is new on every launch
  (`~/.aiur/logs/<launch>/log`), so none of it may live there (#2722). It shares
  the instance- and repository-qualified root of other daemon-private state.

  An `Application` env override (`:runtime_state_dir`) wins outright; tests use
  it to give each case its own root.
  """
  @spec runtime_state_dir() :: {:ok, Path.t()} | {:error, atom()}
  def runtime_state_dir do
    case Application.get_env(:aiur, :runtime_state_dir) do
      path when is_binary(path) and path != "" -> {:ok, path}
      _ -> decision_state_dir()
    end
  end

  @doc "Returns a filename-safe project identity leaf, or `aiur` if unavailable."
  @spec repo_name() :: String.t()
  def repo_name do
    case safe_project_identity() do
      identity when is_binary(identity) and identity != "" ->
        identity
        |> String.split("/")
        |> List.last()
        |> sanitize()
        |> default_if_empty()

      _ ->
        "aiur"
    end
  end

  @doc """
  Returns a filename-safe, collision-resistant project identity. Unlike
  `repo_name/0`, this retains the owner/project identity so project-scoped
  ledgers cannot collide when different owners use the same repository name.
  """
  @spec project_name() :: String.t()
  def project_name do
    case safe_project_identity() do
      identity when is_binary(identity) and identity != "" ->
        digest = :crypto.hash(:sha256, identity) |> Base.url_encode64(padding: false) |> binary_part(0, 12)
        "#{identity |> sanitize() |> default_if_empty()}-#{digest}"

      _ ->
        repo_name()
    end
  end

  @doc """
  Replaces any character outside `[A-Za-z0-9._-]` with `_`. Used for
  per-issue identifiers and repo names that may contain `/`, `:`, or
  other characters that would break filesystem paths.
  """
  @spec sanitize(String.t()) :: String.t()
  def sanitize(name) when is_binary(name) do
    String.replace(name, ~r/[^A-Za-z0-9._-]/, "_")
  end

  @doc """
  Like `sanitize/1`, but substitutes `default` when `value` is `nil`.

  Canonical home of the former per-site `safe_identifier/1` copies
  (workspace dirs, opencode model ids/session rows, hook-settings temp
  files, test-reset workspace paths). These names are join keys across
  subsystems: they must all derive from this one function, byte-identically,
  or cross-subsystem lookups break.
  """
  @spec sanitize(String.t() | nil, String.t()) :: String.t()
  def sanitize(value, default) when is_binary(default) do
    sanitize(value || default)
  end

  @doc "Absolute root beneath which every per-repository state node lives."
  @spec repo_state_root() :: Path.t()
  def repo_state_root do
    Application.get_env(:aiur, :repo_base_root) || Path.join(state_root(), "repo")
  end

  @doc "Absolute path of the per-repository state node for `repo_url`."
  @spec repo_state_path(String.t()) :: Path.t()
  def repo_state_path(repo_url) when is_binary(repo_url),
    do: Path.join(repo_state_root(), repo_slug(repo_url))

  @doc "Path of the per-repository state node relative to its owning home directory."
  @spec repo_state_relative_path(String.t()) :: Path.t()
  def repo_state_relative_path(repo_url) when is_binary(repo_url),
    do: Path.join([".aiur", "repo", repo_slug(repo_url)])

  @doc false
  @spec repo_cache_sidecars() :: [String.t()]
  def repo_cache_sidecars, do: @repo_cache_sidecars

  @doc false
  @spec repo_cache_sidecar_paths(Path.t()) :: [Path.t()]
  def repo_cache_sidecar_paths(root) when is_binary(root) do
    Enum.map(@repo_cache_sidecars, &Path.join(root, &1))
  end

  # Reduce a repo URL or local path to a stable `<owner>/<name>`-style slug for
  # the base directory. Handles https/ssh URLs and bare local paths. Rejects
  # path-traversal components (`..`) so a malicious or malformed repo identity
  # can never resolve outside the state root — defense in depth, since the CLI
  # already validates the slug at its boundary.
  @doc false
  @spec repo_slug(String.t()) :: String.t()
  def repo_slug(repo_url) when is_binary(repo_url) do
    slug =
      repo_url
      |> String.trim_trailing("/")
      |> String.replace_suffix(".git", "")
      |> String.split(~r{[/:]})
      |> Enum.reject(&(&1 in ["", "https", "http", "ssh", "git", "github.com"]))
      |> Enum.take(-2)
      |> Enum.join("/")

    if Enum.any?(Path.split(slug), &(&1 == "..")) do
      raise ArgumentError,
            "repo identity must not escape the state root (got: #{inspect(repo_url)})"
    end

    slug
  end

  defp safe_project_identity do
    source = Application.get_env(:aiur, :project_identity_source, Aiur.Tracker)
    source.project_identity()
  rescue
    _ -> nil
  catch
    _, _ -> nil
  end

  defp default_if_empty(""), do: "aiur"
  defp default_if_empty(value), do: value

  defp resolve_decision_state_dir do
    with {:ok, instance_key} <- decision_instance_key(),
         {:ok, project_leaf} <- decision_project_leaf() do
      root = decision_state_root()
      candidate = Path.join([root, instance_key, project_leaf])
      contain_within_root(root, candidate)
    end
  end

  defp decision_instance_key do
    case System.get_env("AIUR_INSTANCE_KEY") do
      key when is_binary(key) and key != "" -> {:ok, sanitize(key)}
      _ -> {:error, :missing_instance_key}
    end
  end

  # Rejects unavailable identity outright rather than falling back to a
  # shared default the way `repo_name/0` does — `AIUR_INSTANCE_KEY` already
  # guarantees per-project uniqueness once validated non-empty, so a
  # genuinely-resolved leaf that happens to read "aiur" (e.g. this very
  # repo) is not itself a collision risk and must not be rejected.
  defp decision_project_leaf do
    with identity when is_binary(identity) and identity != "" <- safe_project_identity(),
         leaf <- identity |> String.split("/") |> List.last() |> sanitize(),
         false <- leaf in ["", ".", ".."] do
      {:ok, leaf}
    else
      _ -> {:error, :missing_project_identity}
    end
  end

  defp decision_state_root do
    Aiur.TestRunState.decision_state_root(Path.join(File.cwd!(), ".aiur-state"))
  end

  defp contain_within_root(root, candidate) do
    case PathSafety.contained?(root, candidate) do
      {:ok, %{root: same, candidate: same}} -> {:error, :decision_path_equals_root}
      {:ok, %{candidate: canonical_candidate}} -> {:ok, canonical_candidate}
      {:error, :outside_root} -> {:error, :decision_path_outside_root}
      {:error, :unreadable} -> {:error, :decision_path_unreadable}
    end
  end
end
