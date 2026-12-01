defmodule Aiur.Retention.Hook do
  @moduledoc "Runs an optional project retention extension without a shell."

  @timeout_ms 30_000

  @spec run(String.t() | nil, :report | :apply, map()) :: {:ok, map() | nil} | {:error, term()}
  def run(nil, _action, _policy), do: {:ok, nil}

  def run(path, action, policy) when is_binary(path) and action in [:report, :apply] do
    executable = Path.expand(path)

    with {:ok, %{type: :regular, mode: mode}} <- File.lstat(executable),
         true <- Bitwise.band(mode, 0o111) != 0,
         {:ok, output} <- invoke(executable, action, Jason.encode!(policy)) do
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

  defp invoke(executable, action, input) do
    input_path = Path.join(System.get_env("TMPDIR") || System.tmp_dir!(), "aiur-retention-hook-#{System.unique_integer([:positive])}.json")

    try do
      with :ok <- File.write(input_path, input) do
        task =
          Task.async(fn ->
            System.cmd("/bin/sh", ["-c", "exec env -i PATH=/usr/bin:/bin \"$1\" \"$2\" < \"$3\"", "aiur-retention-hook", executable, Atom.to_string(action), input_path], stderr_to_stdout: true)
          end)

        case Task.yield(task, @timeout_ms) || Task.shutdown(task, :brutal_kill) do
          {:ok, {output, 0}} -> {:ok, output}
          {:ok, {_output, status}} -> {:error, {:exit_status, status}}
          nil -> {:error, :timeout}
          {:exit, reason} -> {:error, {:exit, reason}}
        end
      end
    after
      File.rm(input_path)
    end
  rescue
    error -> {:error, {:spawn_failed, Exception.message(error)}}
  end
end
