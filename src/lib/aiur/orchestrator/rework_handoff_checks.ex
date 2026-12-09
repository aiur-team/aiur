defmodule Aiur.Orchestrator.ReworkHandoffChecks do
  @moduledoc false

  alias Aiur.GitHub.{CiReadiness, FailureEvidence}
  alias Aiur.GitHub.Client, as: GitHubClient
  alias Aiur.Signal

  @failed_conclusions ~w(action_required failure startup_failure timed_out)

  @spec for_pr(term(), String.t() | nil, map(), keyword()) :: {:blocked, [String.t()]} | :allow | :inherited
  def for_pr(dispatch_head, current_head, pr, opts) do
    base = if opts[:verify_inherited_failure], do: get_in(pr, ["base", "sha"])
    agent_handoff_blockers(dispatch_head, current_head, Keyword.put(opts, :inherited_failure_base, base))
  end

  @spec agent_handoff_blockers(String.t() | atom() | nil, String.t() | nil, keyword()) ::
          {:blocked, [String.t()]} | :allow | :inherited
  def agent_handoff_blockers(dispatch_head, current_head, opts) do
    with true <- is_binary(dispatch_head) and dispatch_head not in ["", :pending, :lookup_failed],
         true <- current_head == dispatch_head,
         {:ok, required} when required != [] <- required_checks(opts),
         {:ok, %{check_runs: runs, commit_status: status}} <- ci_status(dispatch_head, opts) do
      failed = failed_required_checks(required, runs, Map.get(status, "statuses", []))
      blocked_unless_inherited(failed, required, dispatch_head, opts)
    else
      _unknown_or_changed -> :allow
    end
  end

  @spec alert_no_op_rework(String.t(), String.t() | atom() | nil, String.t() | nil, keyword()) :: term()
  def alert_no_op_rework(issue_key, dispatch_head, current_head, opts) do
    case agent_handoff_blockers(dispatch_head, current_head, opts) do
      {:blocked, checks} -> no_op_rework_attention(issue_key, dispatch_head, checks, opts)
      _ -> :ok
    end
  end

  defp blocked_unless_inherited([], _required, _head, _opts), do: :allow

  defp blocked_unless_inherited(failed, required, head, opts) do
    base = opts[:inherited_failure_base]

    with true <- is_binary(base) and base not in ["", head],
         {:ok, %{check_runs: runs, commit_status: status}} <- ci_status(base, opts),
         base_failures = failed_required_checks(required, runs, Map.get(status, "statuses", [])),
         true <- Enum.all?(failed, &verified_same_failure?(&1, base_failures, opts)) do
      :inherited
    else
      _ -> {:blocked, failed |> Enum.map(&elem(&1, 0)) |> Enum.uniq()}
    end
  end

  defp verified_same_failure?({name, {kind, source}, result, evidence}, base_failures, opts) when is_integer(source) do
    case diagnostic(evidence, opts) do
      nil ->
        false

      signature ->
        Enum.any?(base_failures, fn
          {^name, {^kind, ^source}, ^result, baseline} -> diagnostic(baseline, opts) == signature
          _ -> false
        end)
    end
  end

  defp verified_same_failure?(_failure, _base_failures, _opts), do: false

  defp diagnostic(%{"output" => output} = run, opts) when is_map(output) do
    case meaningful_lines([output["summary"], output["text"]]) do
      [] -> check_annotations(run["id"], opts)
      lines -> lines
    end
  end

  defp diagnostic(%{"id" => id, "name" => _}, opts), do: check_annotations(id, opts)

  defp diagnostic(%{"description" => description}, _opts) do
    case meaningful_lines([description]) do
      [] -> nil
      lines -> lines
    end
  end

  defp diagnostic(_evidence, _opts), do: nil

  defp check_annotations(id, opts) when is_integer(id) do
    case FailureEvidence.annotations(id, opts[:github_opts] || []) do
      {:ok, rows} -> annotation_diagnostic(rows)
      _ -> nil
    end
  end

  defp check_annotations(_id, _opts), do: nil

  defp annotation_diagnostic(rows) do
    case meaningful_lines(for %{"annotation_level" => "failure", "message" => message} <- rows, do: message) do
      [] -> nil
      lines -> lines
    end
  end

  defp meaningful_lines(texts) do
    texts
    |> Enum.filter(&is_binary/1)
    |> Enum.flat_map(&String.split(&1, "\n", trim: true))
    |> Enum.map(&String.trim/1)
    |> Enum.reject(&(&1 == "" or Regex.match?(~r/\AProcess completed with exit code \d+\.\z/, &1)))
    |> Enum.uniq()
    |> Enum.sort()
  end

  defp required_checks(opts) do
    fetcher = Keyword.get(opts, :required_checks_fetcher, &CiReadiness.fetch_required_checks/1)
    fetcher.(Keyword.get(opts, :github_opts, []))
  end

  defp ci_status(head_sha, opts) do
    fetcher = Keyword.get(opts, :commit_ci_status_fetcher, &GitHubClient.fetch_commit_ci_status/1)
    fetcher.(head_sha)
  end

  defp failed_required_checks(required, runs, statuses) do
    runs = latest_check_runs(runs)

    Enum.flat_map(required, fn %{name: name, app_id: app_id} ->
      run_failures =
        for %{"name" => ^name, "status" => "completed", "conclusion" => conclusion} = run <- runs,
            conclusion in @failed_conclusions,
            source <- [get_in(run, ["app", "id"])],
            app_id in [nil, -1] or source == app_id,
            do: {name, {:check, source}, conclusion, run}

      status_failures =
        for %{"context" => ^name, "state" => state} = status <- statuses,
            app_id in [nil, -1] and state in ["error", "failure"],
            do: {name, {:status, get_in(status, ["creator", "id"])}, state, status}

      run_failures ++ status_failures
    end)
  end

  defp latest_check_runs(runs) do
    runs
    |> Enum.reject(fn run ->
      name = Map.get(run, "name")
      is_binary(name) and String.ends_with?(String.downcase(String.trim(name)), "(non-blocking)")
    end)
    |> Enum.group_by(fn run ->
      {Map.get(run, "check_suite_id") || get_in(run, ["check_suite", "id"]) || Map.get(run, "id"), Map.get(run, "name")}
    end)
    |> Enum.map(fn {_key, grouped} -> Enum.max_by(grouped, &(Map.get(&1, "started_at") || Map.get(&1, "completed_at") || "")) end)
  end

  defp no_op_rework_attention(issue_key, head_sha, checks, opts) do
    emit_alert_fun = Keyword.get(opts, :emit_alert_fun, &Signal.alert/2)

    emit_alert_fun.(
      "ticket.#{issue_key}.agent.attention.no_op_rework",
      issue: issue_key,
      message: "Rework for ticket #{issue_key} ended without a new PR head while required checks are failing on #{String.slice(head_sha, 0, 7)}: #{Enum.join(checks, ", ")}.",
      reason:
        "The rework hand-back was refused because the PR head is unchanged and required CI checks are failing. Inspect the latest Executor rework comment and failing checks, then make the requested fix or explain why it cannot be made.",
      needs_attention: true,
      severity: "warning",
      central: true
    )
  end
end
