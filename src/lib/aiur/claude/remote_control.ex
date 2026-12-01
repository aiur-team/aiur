defmodule Aiur.Claude.RemoteControl do
  @moduledoc """
  Stateless helpers shared by the Claude Remote Control path.

  Remote Control runs as a flag on an interactive `claude` REPL spawned by
  `Aiur.Claude.ReplAgent`; this module holds the pure utilities that path
  needs but that don't belong to a single session process:

    * `parse_session_url/1` — extract the `https://claude.ai/code/session_…`
      URL the REPL prints to its pane on attach,
    * `ensure_workspace_trusted/2` — pre-seed the per-project trust flag in
      `~/.claude.json` so RC will start in the workspace,
    * `resolve_transcript_path/1` / `newest_transcript/3` — locate the
      session's `.jsonl` transcript so a re-dispatched agent resumes by cwd,
    * `graceful_kill/1` / `graceful_kill_tree/1` — SIGTERM→SIGKILL a tracked
      OS pid (and, for the headless `bash -c` wrapper, its orphaned subtree),
    * `reap_orphaned_servers/0` — sweep RC debug files left by a crashed aiur
      (or `reap_orphaned_servers/1` against a caller-supplied debug dir),

  ## Workspace trust

  RC refuses to start in an untrusted directory. Unlike the headless
  `--print` path, it honors the per-project `hasTrustDialogAccepted` flag
  in `~/.claude.json`. `ensure_workspace_trusted/2` pre-seeds that one key
  with an atomic, backup-guarded edit. The read-modify-write must be
  serialized by the caller (the Orchestrator's `handle_call`) so
  simultaneous toggles can't clobber each other's keys.
  """

  require Logger

  alias Aiur.Fs
  alias Aiur.Jsonl

  @session_url_regex ~r{https://claude\.ai/code/session_[A-Za-z0-9]+}
  @workspace_reap_max_sweeps 6
  @workspace_reap_backoff_ms 100

  # --------------------------------------------------------------- url parse

  @doc """
  Extract the `https://claude.ai/code/session_…` URL from a captured RC
  output line, or `nil` when absent. The TUI line that carries it is
  `Continue coding in the Claude mobile app or https://claude.ai/code/session_…`.
  """
  @spec parse_session_url(String.t()) :: String.t() | nil
  def parse_session_url(text) when is_binary(text) do
    case Regex.run(@session_url_regex, text) do
      [url | _] -> url
      _ -> nil
    end
  end

  def parse_session_url(_), do: nil

  # ----------------------------------------------------------- trust pre-seed

  @doc """
  Ensure the workspace project is trusted so RC will start. Sets
  `projects.<workspace>.hasTrustDialogAccepted = true` in `~/.claude.json`
  (override with `:path` for tests). The edit is atomic (write to a temp
  file, then rename) and backup-guarded, and idempotent when the flag is
  already set.

  Must be called from a serialized context (the Orchestrator's
  `handle_call`) so concurrent toggles can't clobber each other's keys.
  """
  @spec ensure_workspace_trusted(Path.t(), keyword()) :: :ok | {:error, term()}
  def ensure_workspace_trusted(workspace, opts \\ []) when is_binary(workspace) do
    path = Keyword.get(opts, :path) || default_claude_json()

    with {:ok, raw} <- read_or_empty(path),
         {:ok, config} <- decode_config(raw) do
      projects = Map.get(config, "projects", %{})
      project = Map.get(projects, workspace, %{})

      if Map.get(project, "hasTrustDialogAccepted") == true do
        :ok
      else
        updated_project = Map.put(project, "hasTrustDialogAccepted", true)
        updated = Map.put(config, "projects", Map.put(projects, workspace, updated_project))
        Fs.atomic_write(path, Jason.encode!(updated))
      end
    end
  end

  defp read_or_empty(path) do
    case File.read(path) do
      {:ok, raw} -> {:ok, raw}
      {:error, :enoent} -> {:ok, "{}"}
      {:error, reason} -> {:error, reason}
    end
  end

  defp decode_config(raw) do
    case Jason.decode(raw) do
      {:ok, map} when is_map(map) -> {:ok, map}
      {:ok, _other} -> {:error, :unexpected_config_shape}
      {:error, reason} -> {:error, reason}
    end
  end

  # ----------------------------------------------------------- transcript

  @doc """
  Project-dir slug for a workspace path: every `/` and `.` becomes `-`
  (verified against `~/.claude/projects/`).
  """
  @spec workspace_slug(Path.t()) :: String.t()
  def workspace_slug(workspace) when is_binary(workspace) do
    String.replace(workspace, ~r/[\/.]/, "-")
  end

  @doc """
  Resolve the transcript `.jsonl` path for a session.

  With `:transcript_path` set, returns it verbatim. Otherwise resolves the
  newest cwd-matching transcript in the workspace's project dir (cwd+mtime
  rule — see `newest_transcript/2`). Returns `nil` when none is found.
  Shared with `Aiur.Claude.ReplAgent`, whose REPL sessions resolve the same
  way (the interactive `/remote-control` path writes no `bridge-pointer.json`).
  """
  @spec resolve_transcript_path(keyword()) :: Path.t() | nil
  def resolve_transcript_path(opts) do
    case Keyword.get(opts, :transcript_path) do
      path when is_binary(path) ->
        path

      _ ->
        workspace = Keyword.fetch!(opts, :workspace)
        projects_dir = Keyword.get(opts, :projects_dir) || default_projects_dir()
        since = Keyword.get(opts, :since, 0)
        newest_transcript(Path.join(projects_dir, workspace_slug(workspace)), workspace, since)
    end
  end

  @doc """
  Most-recently-modified `.jsonl` in `dir` whose records reference the
  workspace cwd. The project dir is already workspace-scoped, so
  newest-by-mtime is the primary rule; the cwd check guards against a
  stale unrelated file. Returns `nil` when `dir` has no matching file.
  """
  @spec newest_transcript(Path.t(), Path.t(), integer()) :: Path.t() | nil
  def newest_transcript(dir, workspace, since \\ 0) do
    case File.ls(dir) do
      {:ok, names} ->
        names
        |> Enum.filter(&String.ends_with?(&1, ".jsonl"))
        |> Enum.map(&Path.join(dir, &1))
        |> Enum.filter(&(file_mtime_unix(&1) >= since))
        |> Enum.sort_by(&file_mtime/1, {:desc, DateTime})
        |> Enum.find(&transcript_matches_cwd?(&1, workspace))

      {:error, _} ->
        nil
    end
  end

  @doc """
  Absolute path of the transcript jsonl for a known claude session id in a
  workspace's project dir (`<projects_dir>/<workspace-slug>/<session_id>.jsonl`).

  The claude CLI names a session's transcript by its id, so this is the inverse
  of `newest_transcript/3`'s filename→id read. The resume path uses it to
  confirm a persisted session's transcript still exists before handing
  `--resume <session_id>` to the REPL; a missing file degrades to a clean
  start. Override `:projects_dir` for tests.
  """
  @spec session_transcript_path(Path.t(), String.t(), keyword()) :: Path.t()
  def session_transcript_path(workspace, session_id, opts \\ [])
      when is_binary(workspace) and is_binary(session_id) do
    projects_dir = Keyword.get(opts, :projects_dir) || default_projects_dir()
    Path.join([projects_dir, workspace_slug(workspace), session_id <> ".jsonl"])
  end

  defp file_mtime(path) do
    DateTime.from_unix!(file_mtime_unix(path))
  end

  defp file_mtime_unix(path) do
    case File.stat(path, time: :posix) do
      {:ok, %{mtime: mtime}} -> mtime
      _ -> 0
    end
  end

  defp transcript_matches_cwd?(path, workspace) do
    path
    |> read_transcript()
    |> Enum.any?(fn record -> Map.get(record, "cwd") == workspace end)
  end

  defp read_transcript(nil), do: []

  defp read_transcript(path) do
    case File.read(path) do
      {:ok, contents} ->
        contents
        |> String.split("\n", trim: true)
        |> Enum.flat_map(&decode_transcript_record/1)

      {:error, _} ->
        []
    end
  end

  defp decode_transcript_record(line) do
    case Jsonl.decode_line(line) do
      {:ok, record} -> [record]
      :skip -> []
    end
  end

  @spec graceful_kill(nil | integer()) :: :ok
  defdelegate graceful_kill(os_pid), to: Aiur.ProcessTree

  @spec graceful_kill_tree(nil | integer()) :: :ok
  defdelegate graceful_kill_tree(os_pid), to: Aiur.ProcessTree

  @spec process_tree(integer() | nil) :: [pos_integer()]
  defdelegate process_tree(os_pid), to: Aiur.ProcessTree

  @spec process_group_alive?(nil | integer()) :: boolean()
  defdelegate process_group_alive?(process_group_id), to: Aiur.ProcessTree

  @spec process_group_for_pid(integer() | String.t() | nil) :: integer() | nil
  defdelegate process_group_for_pid(pid), to: Aiur.ProcessTree

  @spec process_alive?(nil | integer()) :: boolean()
  defdelegate process_alive?(os_pid), to: Aiur.ProcessTree

  @spec process_identity(nil | integer()) :: {:ok, term()} | :gone | :unknown
  defdelegate process_identity(os_pid), to: Aiur.ProcessTree

  @spec graceful_kill_process_group(nil | integer()) :: {:ok, :gone | :reaped} | {:error, :group_alive}
  defdelegate graceful_kill_process_group(process_group_id), to: Aiur.ProcessTree

  @spec reap_process_group(nil | integer(), term()) :: {:ok, :gone | :reaped} | {:error, term()}
  defdelegate reap_process_group(process_group_id, expected_identity), to: Aiur.ProcessTree

  @spec reap_process_group(nil | integer(), term(), (integer(), term(), :group -> term())) ::
          {:ok, :gone | :reaped} | {:error, term()}
  defdelegate reap_process_group(process_group_id, expected_identity, reaper), to: Aiur.ProcessTree

  @spec reap_process_tree(nil | integer(), term()) :: :ok | {:error, term()}
  defdelegate reap_process_tree(os_pid, expected_identity), to: Aiur.ProcessTree

  @spec reap_process_tree(nil | integer(), term(), (integer(), term(), :tree -> term())) :: :ok | {:error, term()}
  defdelegate reap_process_tree(os_pid, expected_identity, reaper), to: Aiur.ProcessTree

  @spec reap_process(nil | integer(), term()) :: :ok | {:error, term()}
  defdelegate reap_process(os_pid, expected_identity), to: Aiur.ProcessTree

  @spec reap_process(nil | integer(), term(), (integer(), term(), :process -> term())) :: :ok | {:error, term()}
  defdelegate reap_process(os_pid, expected_identity, reaper), to: Aiur.ProcessTree

  # --------------------------------------------------------------- reap

  @doc """
  Reap `claude remote-control` servers orphaned by a crashed aiur instance.

  The Orchestrator has no `terminate/2` and does not trap exits, so a
  crash/SIGKILL leaves orphan RC servers holding api.anthropic.com
  sessions. Each server's `--debug-file` path embeds the owning BEAM OS
  pid (`rc-<pid>-<n>.debug`); this reaps only servers whose owner pid is
  no longer alive, so live servers from a side-by-side aiur instance are
  never touched. Stray debug files for dead owners are swept too.
  """
  @spec reap_orphaned_servers() :: :ok
  def reap_orphaned_servers, do: reap_orphaned_servers(debug_dir())

  @doc """
  Same as `reap_orphaned_servers/0`, sweeping a caller-supplied debug
  directory instead of the daemon's fixed `aiur-rc` root.

  `reap_orphaned_servers/0` scans the stable per-daemon directory, which is
  shared by nothing else in production. Tests pass a per-VM-unique root (see
  `Aiur.TestSupport.tmp_root!/1`) so two concurrent `mix test` VMs never reap
  each other's debug files.
  """
  @spec reap_orphaned_servers(Path.t()) :: :ok
  def reap_orphaned_servers(dir) when is_binary(dir) do
    case File.ls(dir) do
      {:ok, entries} ->
        entries
        |> Enum.filter(&String.match?(&1, ~r/^rc-\d+-\d+.*\.debug$/))
        |> Enum.each(fn entry -> maybe_reap_orphan(Path.join(dir, entry), entry) end)

      _ ->
        :ok
    end

    :ok
  end

  @doc """
  Reap every process whose working directory lives under `workspace_root`.

  Called on aiur shutdown (`Aiur.Shutdown.cleanup/1`) to kill the whole agent
  tree the backends left reparented to init: the renamed coding agents
  (`aiur-claude`/`codex`), the `opencode` clients they drive, and the `mix` /
  `beam.smp` compile+test children those spawn (#453). Earlier this matched only
  `comm in ~w(claude node)`, so every other tree member survived `aiurdev stop`
  and kept pegging CPU — the sweep is therefore cwd-scoped, not comm-scoped.

  Scoped strictly to processes whose `cwd` is *under* the workspace root (never
  the root itself), so an Executor’s out-of-band process running anywhere else is
  never touched. The running BEAM and its still-supervised descendant tree are
  also spared (`protected_pids`), so a mis-set root can't make aiur kill itself
  or a child it is still managing; orphaned agents have reparented to init, so
  they are not descendants and stay in the kill set.
  """
  @spec reap_workspace_agents(Path.t(), keyword()) :: :ok
  def reap_workspace_agents(workspace_root, opts \\ []) when is_binary(workspace_root) do
    proc_dir = Keyword.get(opts, :proc_dir, "/proc")
    kill_fun = Keyword.get(opts, :kill_fun, &graceful_kill/1)
    protected = {MapSet.new(Keyword.get_lazy(opts, :protected_pids, &self_pid_tree/0)), Keyword.get(opts, :additional_protected_pids, [])}
    max_sweeps = positive_integer(Keyword.get(opts, :max_sweeps), @workspace_reap_max_sweeps)
    backoff_ms = non_negative_integer(Keyword.get(opts, :backoff_ms), @workspace_reap_backoff_ms)

    case sweep_root(workspace_root) do
      {:ok, root} ->
        reap_workspace_agents_until_empty(root, proc_dir, protected, kill_fun, max_sweeps, backoff_ms)

      :skip ->
        :ok
    end

    :ok
  end

  # The kernel reports `/proc/<pid>/cwd` fully symlink-resolved, so the configured
  # root must be canonicalized too — otherwise a symlinked component (e.g. a
  # `/tmp`→`/private/tmp` parent) makes the prefix match fail and silently spares
  # *every* orphan, the exact #453 symptom. Refuse a dangerously-shallow root as
  # well: a mis-resolved `/` or `/home` would turn the broadened sweep into a
  # host-wide reap.
  defp sweep_root(workspace_root) do
    canonical =
      case Aiur.PathSafety.canonicalize(workspace_root) do
        {:ok, path} -> path
        _ -> Path.expand(workspace_root)
      end

    if shallow_root?(canonical) do
      Logger.warning("reap_workspace_agents refusing_shallow_root root=#{inspect(canonical)}")
      :skip
    else
      {:ok, canonical}
    end
  end

  # "/", "", or a single top-level segment (e.g. "/home") is too broad to sweep.
  defp shallow_root?(path) do
    path
    |> Path.split()
    |> Enum.reject(&(&1 in ["", "/"]))
    |> length() < 2
  end

  defp positive_integer(value, _default) when is_integer(value) and value > 0, do: value
  defp positive_integer(_value, default), do: default

  defp non_negative_integer(value, _default) when is_integer(value) and value >= 0, do: value
  defp non_negative_integer(_value, default), do: default

  defp reap_workspace_agents_until_empty(root, proc_dir, protected, kill_fun, sweeps_left, backoff_ms) do
    pids = workspace_reap_candidates(root, proc_dir, protected)

    case pids do
      [] ->
        :ok

      _ ->
        reap_all(pids, kill_fun)

        if sweeps_left <= 1 do
          log_workspace_reap_survivors(root, proc_dir, protected)
        else
          Process.sleep(backoff_ms)
          reap_workspace_agents_until_empty(root, proc_dir, protected, kill_fun, sweeps_left - 1, backoff_ms)
        end
    end
  end

  defp workspace_reap_candidates(root, proc_dir, {protected, additional}) do
    candidates = workspace_agent_pids(root, proc_dir)
    additional = if is_function(additional, 0), do: additional.(), else: additional
    protected = MapSet.union(protected, MapSet.new(additional))
    Enum.reject(candidates, &MapSet.member?(protected, &1))
  end

  defp log_workspace_reap_survivors(root, proc_dir, protected) do
    case workspace_reap_candidates(root, proc_dir, protected) do
      [] ->
        :ok

      survivors ->
        Logger.warning("reap_workspace_agents exhausted root=#{inspect(root)} survivors=#{inspect(Enum.sort(survivors))}")
    end
  end

  # Kill concurrently, not serially: a single `graceful_kill` blocks up to its
  # SIGTERM+SIGKILL grace, so a serial sweep of a many-agent run (the #453 box
  # had ~30 orphans) could run for the sum of those waits and overrun the stop
  # path's SIGKILL deadline, leaving survivors. Concurrency bounds wall-clock to
  # roughly one grace period regardless of count. `on_timeout: :kill_task` keeps
  # one wedged kill from stalling shutdown — best-effort, like the rest of cleanup.
  defp reap_all(pids, kill_fun) do
    pids
    |> Task.async_stream(kill_fun,
      max_concurrency: min(length(pids), 32),
      timeout: 2 * Aiur.ProcessTree.kill_grace_ms() + 1_000,
      on_timeout: :kill_task,
      ordered: false
    )
    |> Stream.run()
  end

  # The BEAM's own OS pid plus its live descendants — the processes a cwd-scoped
  # sweep must never kill (itself, or a child it is still supervising).
  defp self_pid_tree do
    case Integer.parse(System.pid()) do
      {pid, _} -> Aiur.ProcessTree.process_forest([pid])
      :error -> []
    end
  end

  defp workspace_agent_pids(workspace_root, proc_dir) do
    case File.ls(proc_dir) do
      {:ok, entries} ->
        entries
        |> Enum.filter(fn entry ->
          String.match?(entry, ~r/^\d+$/) and
            workspace_agent?(Path.join(proc_dir, entry), workspace_root)
        end)
        |> Enum.map(&String.to_integer/1)

      _ ->
        []
    end
  end

  defp workspace_agent?(proc_entry, workspace_root) do
    case File.read_link(Path.join(proc_entry, "cwd")) do
      {:ok, cwd} ->
        cwd != workspace_root and String.starts_with?(cwd <> "/", workspace_root <> "/")

      _ ->
        false
    end
  end

  defp maybe_reap_orphan(path, entry) do
    case Regex.run(~r/^rc-(\d+)-\d+.*\.debug$/, entry) do
      [_, owner_pid] ->
        unless Aiur.ProcessTree.os_process_alive?(owner_pid) do
          kill_orphan_server(path)
          File.rm(path)
        end

      _ ->
        :ok
    end
  end

  defp kill_orphan_server(debug_path) do
    case System.find_executable("pkill") do
      nil -> :ok
      pkill -> System.cmd(pkill, ["-f", "remote-control.*#{Regex.escape(debug_path)}"], stderr_to_stdout: true)
    end

    :ok
  rescue
    _ -> :ok
  end

  defp debug_dir, do: Path.join(System.tmp_dir!(), "aiur-rc")

  defp default_claude_json, do: Path.join(System.user_home!(), ".claude.json")

  defp default_projects_dir, do: Path.join([System.user_home!(), ".claude", "projects"])
end
