defmodule Aiur.Retention.Policy do
  @moduledoc "Runs retention candidate selection and safety checks in the bundled Rust policy engine."

  alias Aiur.Config.Paths

  @spec auxiliary_candidates(keyword()) :: {:ok, [map()]} | {:error, term()}
  def auxiliary_candidates(opts) do
    now = opts |> Keyword.get(:now, DateTime.utc_now()) |> DateTime.to_unix()
    logs_root = opts |> Keyword.get(:logs_root, Path.join(System.user_home!(), ".aiur/logs")) |> expand_root()
    current_log_dir = opts |> Keyword.get(:current_log_dir, Paths.log_root_dir()) |> Path.expand()
    prewarm_root = opts |> Keyword.get(:prewarm_root, Paths.repo_state_root()) |> Path.expand()
    log_days = Keyword.get(opts, :log_days, 0)
    prewarm_days = Keyword.get(opts, :prewarm_days, 0)
    prewarm_enabled = if Keyword.get(opts, :prewarm_enabled?, false), do: 1, else: 0

    ["A\t#{now}\t#{log_days}\t#{prewarm_days}\t#{prewarm_enabled}\t#{encode_hex(logs_root)}\t#{encode_hex(current_log_dir)}\t#{encode_hex(prewarm_root)}"]
    |> run_engine()
  end

  @spec logs_root(keyword()) :: Path.t()
  def logs_root(opts), do: opts |> Keyword.get(:logs_root, Path.join(System.user_home!(), ".aiur/logs")) |> expand_root()

  @spec prewarm_root(keyword()) :: Path.t()
  def prewarm_root(opts), do: opts |> Keyword.get(:prewarm_root, Paths.repo_state_root()) |> Path.expand()

  @spec auxiliary_candidate_safe?(atom(), Path.t(), keyword()) :: boolean()
  def auxiliary_candidate_safe?(rule, path, opts) when rule in [:session_logs, :prewarm_base] do
    logs_root = logs_root(opts)
    current_log_dir = opts |> Keyword.get(:current_log_dir, Paths.log_root_dir()) |> Path.expand()
    prewarm_root = prewarm_root(opts)
    prewarm_enabled = if Keyword.get(opts, :prewarm_enabled?, false), do: 1, else: 0
    root = if rule == :session_logs, do: logs_root, else: prewarm_root
    header = "S\t#{rule}\t#{encode_hex(Path.expand(path))}\t#{encode_hex(root)}\t#{encode_hex(current_log_dir)}\t#{prewarm_enabled}"

    case run_raw([header]) do
      {:ok, "S\t1\n"} -> true
      _ -> false
    end
  end

  @spec cleanup_gate(term(), term(), String.t(), boolean(), atom()) :: :ok | {:skipped, atom()}
  def cleanup_gate(current_generation, known_generation, tracker_kind, code_host_available?, fetch_outcome) do
    current = encode_generation(current_generation)
    known = encode_generation(known_generation)
    available = if code_host_available?, do: "1", else: "0"
    outcome = fetch_outcome_name(fetch_outcome)

    case run_raw(["G\t#{current}\t#{known}\t#{tracker_kind}\t#{available}\t#{outcome}"]) do
      {:ok, "G\tok\n"} -> :ok
      {:ok, "G\t" <> reason} -> {:skipped, cleanup_reason(String.trim(reason))}
      _ -> {:skipped, :pull_request_state_unavailable}
    end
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

  defp run_engine(rows) do
    with {:ok, output} <- run_raw(rows), do: decode_candidates(output)
  end

  defp run_raw(rows) do
    temp = Path.join(System.get_env("TMPDIR") || System.tmp_dir!(), "aiur-retention-policy-#{System.unique_integer([:positive])}.txt")
    input = Enum.join(rows, "\n") <> "\n"

    try do
      with :ok <- File.write(temp, input),
           {output, 0} <- System.cmd(engine_path(), [temp], stderr_to_stdout: true) do
        {:ok, output}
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
      ["A", path, rule, bytes] ->
        with {:ok, decoded_path} <- Base.decode16(path, case: :mixed),
             {bytes, ""} <- Integer.parse(bytes),
             {:ok, rule} <- decode_rule(rule) do
          {:ok, %{path: decoded_path, repository: nil, rule: rule, bytes: bytes}}
        else
          _ -> {:error, :invalid_auxiliary_candidate}
        end

      _ ->
        {:error, :invalid_policy_output}
    end
  end

  defp engine_path, do: Application.app_dir(:aiur, "priv/retention-policy")
  defp encode_hex(value), do: Base.encode16(value, case: :lower)
  defp decode_rule("session_logs"), do: {:ok, :session_logs}
  defp decode_rule("prewarm_base"), do: {:ok, :prewarm_base}
  defp decode_rule(_), do: :error
  defp cleanup_reason("live_lease"), do: :live_lease
  defp cleanup_reason("open_pull_request"), do: :open_pull_request
  defp cleanup_reason(_), do: :pull_request_state_unavailable
  defp encode_generation(nil), do: "-"
  defp encode_generation(:unknown), do: "?"
  defp encode_generation(generation), do: Base.encode16(:erlang.term_to_binary(generation), case: :lower)
  defp fetch_outcome_name(:ok_empty), do: "ok_empty"
  defp fetch_outcome_name(:ok_nonempty), do: "ok_nonempty"
  defp fetch_outcome_name(:error), do: "error"
  defp fetch_outcome_name(:not_fetched), do: "not_fetched"
  defp fetch_outcome_name(_), do: "not_fetched"
  defp expand_root("~" <> rest), do: Path.expand(System.user_home!() <> rest)
  defp expand_root(path), do: Path.expand(path)
end
