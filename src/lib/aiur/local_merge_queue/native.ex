defmodule Aiur.LocalMergeQueue.Native do
  @moduledoc false

  require Logger

  alias Aiur.BuildGate
  alias Aiur.Workspace.WipPreservation.Command

  @hook_timeout 1_800_000
  @memory_warning "local merge queue aggregate memory cap unavailable; using a per-process address-space limit"

  @spec git([String.t()], String.t(), pos_integer()) :: {:ok, String.t()} | {:error, term()}
  def git(args, token, timeout) do
    encoded = Base.encode64("x-access-token:" <> token)

    env = [
      {"GIT_CONFIG_COUNT", "1"},
      {"GIT_CONFIG_KEY_0", "http.https://github.com/.extraheader"},
      {"GIT_CONFIG_VALUE_0", "AUTHORIZATION: basic " <> encoded},
      {"GIT_CONFIG_NOSYSTEM", "1"},
      {"GIT_CONFIG_GLOBAL", "/dev/null"}
    ]

    case Command.run(executable(), args, timeout_ms: timeout, env: env, stderr_to_stdout: true) do
      {:ok, {output, 0}} -> {:ok, String.trim(output)}
      {:ok, {_output, 1}} -> {:error, :candidate_not_landed}
      {:ok, {_output, 4}} -> {:error, :local_queue_push_not_applied}
      _ -> {:error, {:local_queue_git_failed, hd(args)}}
    end
  end

  @spec hook(String.t(), Path.t(), Path.t(), String.t(), Path.t(), pos_integer()) :: :passed | :failed | {:error, term()}
  def hook(mode, job, runner, command, log, timeout \\ @hook_timeout) do
    deadline = System.os_time(:millisecond) + timeout
    args = [mode, job, runner, command, log, Integer.to_string(deadline)]
    # Publish has its own worker and does not reserve a slot while uploading.
    build_env = if mode == "check", do: BuildGate.shell_env(), else: []
    env = build_env ++ [{"GIT_CONFIG_NOSYSTEM", "1"}, {"GIT_CONFIG_GLOBAL", "/dev/null"}, {"GIT_CONFIG_COUNT", "0"}]

    case run_with_gate(executable(), args, env, timeout) do
      {:ok, {output, status}} ->
        if String.contains?(output, "warning: " <> @memory_warning), do: Logger.warning(@memory_warning)
        hook_result(status, mode)

      _ ->
        {:error, {:local_queue_hook_unavailable, mode}}
    end
  end

  defp hook_result(0, _mode), do: :passed
  defp hook_result(10, _mode), do: :failed
  defp hook_result(_status, mode), do: {:error, {:local_queue_hook_unavailable, mode}}

  defp run_with_gate(executable, args, env, timeout) do
    case List.keyfind(env, "BASH_ENV", 0) do
      {_, _hook} ->
        shell = "type aiur_build_gate_run_or_reuse >/dev/null || exit 70; aiur_build_gate_run_or_reuse local-merge \"$@\""
        Command.run("bash", ["-c", shell, "local-merge", executable | args], timeout_ms: timeout, env: env, stderr_to_stdout: true)

      nil ->
        Command.run(executable, args, timeout_ms: timeout, env: env, stderr_to_stdout: true)
    end
  end

  defp executable, do: Application.app_dir(:aiur, "priv/local-merge-queue")
end
