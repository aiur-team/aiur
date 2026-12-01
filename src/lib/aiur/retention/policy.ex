defmodule Aiur.Retention.Policy do
  @moduledoc "Runs workspace retention selection in the bundled Rust policy engine."

  @type workspace :: %{
          required(:path) => Path.t(),
          required(:repository) => String.t(),
          required(:ticket_state) => String.t(),
          required(:closed_at) => DateTime.t() | nil,
          required(:labels) => [String.t()],
          required(:modified_at) => DateTime.t(),
          optional(:bytes) => non_neg_integer()
        }

  @spec workspace_candidates([workspace()], keyword()) :: {:ok, [map()]} | {:error, term()}
  def workspace_candidates(workspaces, opts) do
    now = Keyword.fetch!(opts, :now)
    days = Keyword.fetch!(opts, :closed_days)
    newest = Keyword.fetch!(opts, :newest_per_repository)
    input = ["P\t#{DateTime.to_unix(now)}\t#{days}\t#{newest}"] ++ Enum.map(workspaces, &workspace_row/1)
    run_engine(input)
  end

  @spec report([map()]) :: %{reclaimable_bytes: non_neg_integer(), rules: map(), candidates: [map()]}
  def report(candidates) do
    by_rule = Enum.group_by(candidates, & &1.rule)

    %{
      reclaimable_bytes: Enum.reduce(candidates, 0, &(&1.bytes + &2)),
      rules: Map.new(by_rule, fn {rule, rows} -> {rule, Enum.reduce(rows, 0, &(&1.bytes + &2))} end),
      candidates: candidates
    }
  end

  defp workspace_row(workspace) do
    closed_at = if workspace.closed_at, do: DateTime.to_unix(workspace.closed_at), else: "-"
    labels = Enum.map_join(workspace.labels, ",", &encode_hex/1)

    [
      "W",
      encode_hex(workspace.path),
      encode_hex(workspace.repository),
      encode_hex(workspace.ticket_state),
      to_string(closed_at),
      to_string(DateTime.to_unix(workspace.modified_at)),
      to_string(Map.get(workspace, :bytes, 0)),
      labels
    ]
    |> Enum.join("\t")
  end

  defp run_engine(rows) do
    temp = Path.join(System.get_env("TMPDIR") || System.tmp_dir!(), "aiur-retention-policy-#{System.unique_integer([:positive])}.txt")
    input = Enum.join(rows, "\n") <> "\n"

    try do
      with :ok <- File.write(temp, input),
           {output, 0} <- System.cmd(engine_path(), [temp], stderr_to_stdout: true),
           {:ok, candidates} <- decode_candidates(output) do
        {:ok, candidates}
      else
        {:error, reason} -> {:error, {:policy_input_failed, reason}}
        {output, status} when is_binary(output) and is_integer(status) -> {:error, {:policy_engine_failed, status, output}}
        other -> {:error, {:unexpected_policy_result, other}}
      end
    after
      File.rm(temp)
    end
  rescue
    error -> {:error, {:policy_engine_unavailable, Exception.message(error)}}
  end

  defp decode_candidates(output) do
    output
    |> String.split("\n", trim: true)
    |> Enum.reduce_while({:ok, []}, fn line, {:ok, candidates} ->
      case decode_line(line) do
        {:ok, candidate} -> {:cont, {:ok, [candidate | candidates]}}
        {:error, reason} -> {:halt, {:error, reason}}
      end
    end)
    |> case do
      {:ok, candidates} -> {:ok, Enum.reverse(candidates)}
      error -> error
    end
  end

  defp decode_line(line) do
    case String.split(line, "\t") do
      ["C", path, repository, bytes] ->
        case decode_candidate(path, repository, bytes) do
          {:ok, candidate} -> {:ok, candidate}
          :error -> {:error, :invalid_policy_candidate}
        end

      _ ->
        {:error, :invalid_policy_output}
    end
  end

  defp decode_candidate(path, repository, bytes) do
    with {:ok, path} <- Base.decode16(path, case: :mixed),
         {:ok, repository} <- Base.decode16(repository, case: :mixed),
         {bytes, ""} <- Integer.parse(bytes) do
      {:ok, %{path: path, repository: repository, rule: :closed_workspace, bytes: bytes}}
    else
      _ -> :error
    end
  end

  defp engine_path, do: Application.app_dir(:aiur, "priv/retention-policy")
  defp encode_hex(value), do: Base.encode16(value, case: :lower)
end
