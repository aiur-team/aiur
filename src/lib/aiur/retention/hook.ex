defmodule Aiur.Retention.Hook do
  @moduledoc "Runs an optional project retention extension in an isolated process group."

  @timeout_ms 30_000

  @spec run(String.t() | nil, :report | :apply, map()) :: {:ok, map() | nil} | {:error, term()}
  def run(nil, _action, _policy), do: {:ok, nil}

  def run(path, action, policy), do: run(path, action, policy, @timeout_ms)

  @doc false
  @spec run(String.t(), :report | :apply, map(), pos_integer()) :: {:ok, map()} | {:error, term()}
  def run(path, action, policy, timeout_ms), do: run(path, action, policy, timeout_ms, [])

  @doc false
  @spec run(String.t(), :report | :apply, map(), pos_integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def run(path, action, policy, timeout_ms, opts) when is_list(opts),
    do: run_validated(path, action, policy, timeout_ms)

  defp run_validated(path, action, policy, timeout_ms)
       when is_binary(path) and action in [:report, :apply] and is_integer(timeout_ms) and timeout_ms > 0 do
    executable = Path.expand(path)

    with {:ok, %{type: :regular, mode: mode}} <- File.lstat(executable),
         true <- Bitwise.band(mode, 0o111) != 0,
         {:ok, output} <- invoke(executable, action, Jason.encode!(policy), timeout_ms) do
      case Jason.decode(output) do
        {:ok, result} when is_map(result) -> {:ok, result}
        _ -> {:error, :invalid_hook_json}
      end
    else
      false -> {:error, :hook_not_executable}
      {:error, reason} -> {:error, {:hook_failed, reason}}
      _ -> {:error, :invalid_hook_path}
    end
  end

  defp invoke(executable, action, input, timeout_ms) when is_integer(timeout_ms) and timeout_ms > 0 do
    input_path = Path.join(System.get_env("TMPDIR") || System.tmp_dir!(), "aiur-retention-hook-#{System.unique_integer([:positive])}.json")
    pid_path = input_path <> ".pid"
    script = "exec env -i PATH=/usr/bin:/bin \"$1\" \"$2\" < \"$3\""

    try do
      with :ok <- File.write(input_path, input),
           {:ok, port} <- open_hook(script, executable, Atom.to_string(action), input_path, pid_path) do
        case await_hook(port, System.monotonic_time(:millisecond) + timeout_ms, []) do
          {:error, :timeout} ->
            kill_group(port, pid_path)
            {:error, :timeout}

          result ->
            result
        end
      end
    after
      File.rm(input_path)
      File.rm(pid_path)
    end
  rescue
    error -> {:error, {:spawn_failed, Exception.message(error)}}
  end

  defp open_hook(script, executable, action, input_path, pid_path) do
    shell = System.find_executable("sh") || "/bin/sh"
    setsid = System.find_executable("setsid")

    {program, args} =
      if is_binary(setsid) do
        group_script = "echo $$ > \"$1\"; shift; #{script}"
        {setsid, ["--fork", "--wait", shell, "-c", group_script, "aiur-retention-hook", pid_path, executable, action, input_path]}
      else
        {shell, ["-c", script, "aiur-retention-hook", executable, action, input_path]}
      end

    port =
      Port.open({:spawn_executable, String.to_charlist(program)}, [
        :binary,
        :exit_status,
        :stderr_to_stdout,
        :use_stdio,
        :hide,
        args: Enum.map(args, &String.to_charlist/1),
        env: [{~c"PATH", ~c"/usr/bin:/bin"}]
      ])

    {:ok, port}
  rescue
    error -> {:error, {:open_failed, Exception.message(error)}}
  end

  defp await_hook(port, deadline, chunks) do
    remaining = max(deadline - System.monotonic_time(:millisecond), 0)

    receive do
      {^port, {:data, data}} -> await_hook(port, deadline, [data | chunks])
      {^port, {:exit_status, 0}} -> {:ok, chunks |> Enum.reverse() |> IO.iodata_to_binary()}
      {^port, {:exit_status, status}} -> {:error, {:exit_status, status}}
    after
      remaining ->
        {:error, :timeout}
    end
  end

  defp kill_group(port, pid_path) do
    case File.read(pid_path) do
      {:ok, text} ->
        case Integer.parse(String.trim(text)) do
          {group, ""} when group > 0 ->
            _ = System.cmd("/bin/kill", ["-TERM", "--", "-#{group}"], stderr_to_stdout: true)
            Process.sleep(100)
            _ = System.cmd("/bin/kill", ["-KILL", "--", "-#{group}"], stderr_to_stdout: true)

          _ ->
            :ok
        end

      _ ->
        :ok
    end

    if Port.info(port), do: Port.close(port)
    :ok
  rescue
    _ -> :ok
  end
end
