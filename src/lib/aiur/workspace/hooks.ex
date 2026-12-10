defmodule Aiur.Workspace.Hooks do
  @moduledoc "Workspace lifecycle hooks: run_hook/5 with env-scrub and Task-timeout envelope, after-create / after-run / before-remove dispatch, and GitHub connectivity preflight."

  require Logger
  alias Aiur.{AgentBuildGuard, BuildGate, Config, RepoBase, Signal}
  alias Aiur.AgentEnvironment.GitIdentity
  alias Aiur.Workspace.{Context, HookActivity, Preflight, Reconstruction, Remote}

  @spec run_after_create(Path.t(), map(), boolean() | :materialized, String.t() | nil) ::
          :ok | {:error, term()}
  def run_after_create(workspace, issue_context, created?, worker_host) do
    hooks = Config.settings!().hooks

    run_after_create_hook(hooks.after_create, workspace, issue_context, created?, worker_host)
  end

  # Materialized from the warm base — aiur already populated + branched the
  # workspace, so the cold-clone after_create hook must NOT run.
  defp run_after_create_hook(_command, _workspace, _issue_context, created?, _worker_host)
       when created? != true,
       do: :ok

  defp run_after_create_hook(nil, _workspace, _issue_context, true, _worker_host), do: :ok

  defp run_after_create_hook(command, workspace, issue_context, true, nil) do
    Reconstruction.run(workspace, fn stage ->
      run_reconstruction_hook(command, stage, issue_context, "after_create")
    end)
  end

  defp run_after_create_hook(command, workspace, issue_context, true, worker_host)
       when is_binary(worker_host) do
    run_hook(command, workspace, issue_context, "after_create", worker_host)
  end

  @spec run_after_run(Path.t(), map() | String.t() | nil, String.t() | nil) :: :ok
  def run_after_run(workspace, issue_or_identifier, worker_host \\ nil) when is_binary(workspace) do
    issue_context = Context.build(issue_or_identifier)
    hooks = Config.settings!().hooks

    case hooks.after_run do
      nil ->
        :ok

      command ->
        run_hook(command, workspace, issue_context, "after_run", worker_host)
        |> ignore_hook_failure()
    end
  end

  @spec run_hook(String.t(), Path.t(), map(), String.t(), String.t() | nil) ::
          :ok | {:error, term()}
  def run_hook(command, workspace, issue_context, hook_name, nil),
    do: run_local_hook(command, workspace, issue_context, hook_name, workspace)

  def run_hook(command, workspace, issue_context, hook_name, worker_host) when is_binary(worker_host) do
    hooks = Config.settings!().hooks

    Logger.info("Running workspace hook hook=#{hook_name} #{Context.log_context(issue_context)} workspace=#{workspace} worker_host=#{worker_host}")

    result =
      HookActivity.observe(issue_context, hook_name, hooks.slow_alert_ms, fn ->
        Remote.run_remote_command(worker_host, remote_hook_command(command, workspace, issue_context), hooks.timeout_ms)
      end)

    case result do
      {:ok, cmd_result} ->
        handle_hook_command_result(cmd_result, workspace, issue_context, hook_name)

      {:error, {:workspace_hook_timeout, ^hook_name, _timeout_ms} = reason} ->
        {:error, reason}

      {:error, reason} ->
        {:error, reason}
    end
  end

  @doc false
  @spec run_reconstruction_hook(String.t(), Path.t(), map(), String.t()) ::
          :ok | {:error, term()}
  def run_reconstruction_hook(command, stage, issue_context, hook_name) do
    # Cold-clone hooks require a genuinely empty stage (`git clone ... .`).
    # Keep the pre-hook wrappers in the reconstruction root beside that
    # stage; Reconstruction owns the root, and the support tree is removed
    # before either promotion or failure cleanup.
    build_guard_root = Path.dirname(stage)

    try do
      run_local_hook(command, stage, issue_context, hook_name, build_guard_root)
    after
      File.rm_rf(Path.join(build_guard_root, ".aiur-runtime"))
    end
  end

  defp run_local_hook(command, workspace, issue_context, hook_name, build_guard_root) do
    hooks = Config.settings!().hooks
    timeout_ms = hooks.timeout_ms
    started_at = System.monotonic_time(:millisecond)

    Logger.info("Running workspace hook hook=#{hook_name} #{Context.log_context(issue_context)} workspace=#{workspace} worker_host=local")

    # Scrub Erlang distribution env before running the hook command.
    # Without this, the Executor’s ERL_AFLAGS / RELEASE_NODE /
    # RELEASE_COOKIE propagate into the hook, and any `mix` call in
    # the hook tries to start an Erlang node with the Executor’s
    # name and fails instantly:
    #   `Protocol 'inet_tcp': the name aiur-orangekid@127.0.0.1
    #    seems to be in use by another Erlang node`
    # The error is non-fatal at the shell level (hook continues to
    # the next `&&` chain step which also fails), so deps.get +
    # compile silently produce nothing and the agent pays the cost
    # of the cold fetch on its first turn. Reuses the same scrub
    # that AgentEnvironment applies for the agent's own shell.
    with {:ok, build_gate_env} <- local_build_gate_env(build_guard_root) do
      shell = if build_gate_env == [], do: "sh", else: "bash"

      # local_build_gate_env/1 supplies the only BASH_ENV this boundary may
      # retain; disabled admission leaves the operator value explicitly unset.
      scrubbed_command =
        Aiur.AgentEnvironment.scrub_shell_command(command,
          trusted_bash_env: build_gate_env != []
        )

      startup_env =
        Aiur.AgentEnvironment.system_shell_startup_env()
        |> Enum.reject(fn {name, _value} -> name == "BASH_ENV" and build_gate_env != [] end)

      hook_env =
        startup_env ++ build_gate_env ++ hook_env(issue_context, runner_pid: self()) ++ [{"AIUR_AGENT_WORKSPACE", workspace}]

      result =
        HookActivity.observe(issue_context, hook_name, hooks.slow_alert_ms, fn ->
          run_local_hook_port(shell, scrubbed_command, workspace, hook_env, timeout_ms)
        end)

      case result do
        {:ok, cmd_result} ->
          elapsed_ms = System.monotonic_time(:millisecond) - started_at

          Logger.info("aiur_perf workspace_hook phase=done hook=#{hook_name} #{Context.log_context(issue_context)} elapsed_ms=#{elapsed_ms}")

          handle_hook_command_result(cmd_result, workspace, issue_context, hook_name)

        :timeout ->
          Logger.warning("Workspace hook timed out hook=#{hook_name} #{Context.log_context(issue_context)} workspace=#{workspace} worker_host=local timeout_ms=#{timeout_ms}")

          {:error, {:workspace_hook_timeout, hook_name, timeout_ms}}

        {:error, _reason} = error ->
          error
      end
    end
  end

  defp run_local_hook_port(shell, command, workspace, environment, timeout_ms) do
    executable = System.find_executable(shell)

    if is_nil(executable) do
      {:error, {:workspace_hook_runner_unavailable, shell}}
    else
      port =
        Port.open({:spawn_executable, String.to_charlist(executable)}, [
          :binary,
          :exit_status,
          :use_stdio,
          :stderr_to_stdout,
          {:args, ["-c", command]},
          {:cd, workspace},
          {:env, Enum.map(environment, fn {name, value} -> {String.to_charlist(name), if(is_binary(value), do: String.to_charlist(value), else: false)} end)}
        ])

      # A runner killed mid-hook (redispatch, abort) skips its cleanup. The
      # orphaned hook would keep the checkout busy, so the workspace guardian
      # could never prove it idle and release ownership (#8946).
      watcher =
        case Port.info(port, :os_pid) do
          {:os_pid, os_pid} -> Aiur.ProcessTree.kill_group_on_owner_exit(self(), os_pid)
          # The hook already exited; there is nothing left to orphan.
          nil -> nil
        end

      deadline = System.monotonic_time(:millisecond) + timeout_ms

      try do
        collect_hook_output(port, deadline, [])
      after
        if watcher, do: send(watcher, :finished)
      end
    end
  end

  defp collect_hook_output(port, deadline, chunks) do
    remaining = max(deadline - System.monotonic_time(:millisecond), 0)

    if remaining == 0 do
      terminate_hook_process_group(port)
      flush_hook_port_messages(port)
      :timeout
    else
      receive do
        {^port, {:data, data}} ->
          collect_hook_output(port, deadline, [data | chunks])

        {^port, {:exit_status, status}} ->
          {:ok, {chunks |> Enum.reverse() |> IO.iodata_to_binary(), status}}
      after
        remaining ->
          terminate_hook_process_group(port)
          flush_hook_port_messages(port)
          :timeout
      end
    end
  end

  defp flush_hook_port_messages(port) do
    receive do
      {^port, {:data, _data}} -> flush_hook_port_messages(port)
      {^port, {:exit_status, _status}} -> flush_hook_port_messages(port)
    after
      0 -> :ok
    end
  end

  defp terminate_hook_process_group(port) do
    case Port.info(port, :os_pid) do
      {:os_pid, pid} ->
        pids = Aiur.ProcessTree.process_tree(pid)
        # BEAM's executable port starts a new session with the port PID as
        # its process-group leader; descendants inherit that group by default.
        case Aiur.ProcessTree.graceful_kill_process_group(pid) do
          {:ok, _} ->
            Logger.warning("Terminated timed out workspace hook process group pgid=#{pid} pids=#{inspect(pids)}")

          {:error, reason} ->
            Logger.error("Could not terminate timed out workspace hook process group pgid=#{pid} pids=#{inspect(pids)} reason=#{inspect(reason)}")
            Aiur.ProcessTree.graceful_kill_tree(pid)
        end

        Port.close(port)

      nil ->
        :ok
    end
  rescue
    ArgumentError -> :ok
  end

  defp local_build_gate_env(build_guard_root) do
    case BuildGate.shell_env() do
      [] ->
        {:ok, []}

      build_gate_env ->
        with :ok <- AgentBuildGuard.install(build_guard_root) do
          bin_dir = AgentBuildGuard.bin_dir(build_guard_root)

          path =
            [bin_dir, System.get_env("PATH")]
            |> Enum.reject(&(&1 in [nil, ""]))
            |> Enum.join(":")

          {:ok, [{"AIUR_BUILD_GATE_BIN", bin_dir}, {"PATH", path} | build_gate_env]}
        end
    end
  end

  @doc false
  @spec remote_hook_command(String.t(), Path.t(), map()) :: String.t()
  def remote_hook_command(command, workspace, issue_context) do
    {state_path, environment} =
      hook_env(issue_context, remote?: true)
      |> Enum.split_with(fn {key, _value} -> key == "AIUR_REPO_STATE_PATH" end)

    state_exports =
      Enum.map_join(state_path, "\n", fn {key, value} ->
        [Remote.remote_shell_assign(key, value), "export #{key}"]
        |> Enum.join("\n")
      end)

    exports = Enum.map_join(environment, " ", fn {key, value} -> "#{key}=#{Aiur.Shell.escape(value)}" end)

    prefix =
      [
        state_exports,
        if(exports == "", do: "", else: "export #{exports};")
      ]
      |> Enum.reject(&(&1 == ""))
      |> Enum.join("\n")

    scrubbed_command = Aiur.AgentEnvironment.scrub_shell_command(command)

    if prefix == "" do
      "cd #{Aiur.Shell.escape(workspace)} && #{scrubbed_command}"
    else
      "#{prefix}\ncd #{Aiur.Shell.escape(workspace)} && #{scrubbed_command}"
    end
  end

  @doc false
  @spec handle_hook_command_result({iodata(), non_neg_integer()}, Path.t(), map(), String.t()) ::
          :ok | {:error, term()}
  def handle_hook_command_result({output, 0}, _workspace, issue_context, hook_name) do
    # Log a small tail of successful output. Hooks pre-warm deps and
    # compile; when the hook silently does nothing (e.g. `mix
    # deps.get` was no-op because the inner shell exited early on a
    # masked error), the elapsed time looks fine but agents still pay
    # the deps.get cost on first turn. Visible tail catches that
    # regression early.
    tail = sanitize_hook_output_for_log(output, 512)

    Logger.debug("Workspace hook ok hook=#{hook_name} #{Context.log_context(issue_context)} output_tail=#{inspect(tail)}")

    :ok
  end

  def handle_hook_command_result({output, status}, workspace, issue_context, hook_name) do
    sanitized_output = sanitize_hook_output_for_log(output)

    Logger.warning("Workspace hook failed hook=#{hook_name} #{Context.log_context(issue_context)} workspace=#{workspace} status=#{status} output=#{inspect(sanitized_output)}")

    {:error, {:workspace_hook_failed, hook_name, status, output}}
  end

  @doc false
  @spec ignore_hook_failure(:ok | {:error, term()}) :: :ok
  def ignore_hook_failure(:ok), do: :ok
  def ignore_hook_failure({:error, _reason}), do: :ok

  @doc false
  @spec run_github_preflight(Path.t(), map(), String.t() | nil) :: :ok | {:error, term()}
  def run_github_preflight(workspace, issue_context, worker_host) do
    if preflight = Preflight.registered() do
      case preflight.run(workspace, worker_host) do
        :ok ->
          :ok

        {:error, reason} ->
          handle_github_preflight_failure(preflight, workspace, issue_context, worker_host, reason)

        other ->
          handle_github_preflight_unexpected(preflight, workspace, issue_context, worker_host, other)
      end
    else
      :ok
    end
  end

  defp handle_github_preflight_failure(preflight, workspace, issue_context, worker_host, reason) do
    # A local budget hold is a local counter trip, not lost connectivity:
    # raising `system.github.connectivity_lost` for it would send the
    # operator on a DNS/credential hunt for a condition no network or App
    # change can fix (#2429). Provisioning still fails closed — the hold
    # has to clear before the workspace can be used — it just does not
    # fire the wrong blocker.
    unless preflight.local_hold?(reason) do
      emit_workspace_github_preflight_alert(preflight, workspace, issue_context, worker_host, reason)
    end

    {:error, {:workspace_github_connectivity_failed, workspace, reason}}
  end

  defp handle_github_preflight_unexpected(preflight, workspace, issue_context, worker_host, other) do
    reason = {:unexpected_workspace_github_preflight_result, other}
    emit_workspace_github_preflight_alert(preflight, workspace, issue_context, worker_host, reason)
    {:error, {:workspace_github_connectivity_failed, workspace, reason}}
  end

  # Env exported to workspace hooks. `THIS_REPOSITORY_URL` is the repo aiur is
  # operating on (the user's repo, not aiur), so an `after_create` hook can
  # `git clone "$THIS_REPOSITORY_URL" .` without hardcoding the URL.
  # `THIS_BASE_BRANCH` is resolved by RepoBase, keeping generated hooks on the
  # same configured branch as warm-base refresh and materialization.
  #
  # `AIUR_REPO_STATE_PATH` is ALWAYS exported. Scaffolded hooks (which `aiur
  # init` writes for every tracker) guard it with `${VAR:?}`, so a tracker
  # without a repo slug must still receive a usable value or the whole hook
  # aborts. Non-GitHub trackers get the same neutral state path that
  # `AgentEnvironment` hands agents, keeping hooks and agents consistent.
  defp hook_env(issue_context, opts) do
    remote? = Keyword.get(opts, :remote?, false)
    runner_pid = Keyword.get(opts, :runner_pid, self())

    {git_name, git_email} = GitIdentity.identity()

    # Hooks write these into the workspace's local git config so merges they
    # make are not authored by the host's global identity.
    hook_context_env = [
      {"AIUR_GIT_NAME", git_name},
      {"AIUR_GIT_EMAIL", git_email},
      {"AIUR_HOOK_TICKET_ID", to_string(issue_context.issue_id || "")},
      {"AIUR_HOOK_TICKET_IDENTIFIER", to_string(issue_context.issue_identifier || "")},
      {"AIUR_HOOK_RUNNER_PID", inspect(runner_pid)}
    ]

    repository_env =
      case Aiur.Tracker.clone_url() do
        nil ->
          [{"AIUR_REPO_STATE_PATH", repo_state_path(Aiur.AgentEnvironment.neutral_repo_url(), remote?)}]

        repo_url ->
          :ok = RepoBase.ensure_state_tree(repo_url)

          [
            {"THIS_REPOSITORY_URL", repo_url},
            {"THIS_BASE_BRANCH", RepoBase.base_branch()},
            {"AIUR_REPO_STATE_PATH", repo_state_path(repo_url, remote?)}
          ]
      end

    case Map.get(issue_context, :branch_name) do
      branch_name when is_binary(branch_name) and branch_name != "" ->
        [{"AIUR_TICKET_BRANCH", branch_name} | hook_context_env ++ repository_env]

      _ ->
        hook_context_env ++ repository_env
    end
  end

  defp repo_state_path(repo_url, true), do: Path.join("~", RepoBase.repo_relative_path(repo_url))
  defp repo_state_path(repo_url, false), do: RepoBase.repo_path(repo_url)

  defp sanitize_hook_output_for_log(output, max_bytes \\ 2_048) do
    binary_output = IO.iodata_to_binary(output)

    case byte_size(binary_output) <= max_bytes do
      true ->
        binary_output

      false ->
        binary_part(binary_output, 0, max_bytes) <> "... (truncated)"
    end
  end

  defp emit_workspace_github_preflight_alert(preflight, workspace, issue_context, worker_host, reason) do
    message = preflight.failure_message(workspace, issue_context, reason)

    Signal.agent_alert("system.github.connectivity_lost", message,
      reason: message,
      needs_attention: true,
      severity: "warning",
      workspace: workspace,
      worker_host: worker_host
    )
  end
end
