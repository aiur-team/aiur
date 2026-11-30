defmodule Aiur.WorkflowEngine.Expedite do
  @moduledoc false

  alias Aiur.{Config, Issue, MergePolicy, Shell, Tracker, WorkflowEngine}
  alias Aiur.Orchestrator.{Slots, State}
  alias Aiur.Workspace.Remote

  @spec admit(Issue.t(), State.t(), GenServer.server()) :: {:ok, Issue.t()} | {:held, term()}
  def admit(issue, state, server \\ Aiur.Project.via(WorkflowEngine))

  def admit(%Issue{} = issue, state, server) do
    if Enum.any?(issue.labels, &(String.downcase(&1) == "fast-lane")) do
      settings = Config.settings!()

      request = %{
        issue: Map.merge(Map.take(issue, [:id, :identifier, :title, :url, :labels]), %{full_ci: full_ci?(issue.labels, [], settings), stacked: not is_nil(issue.optimistic_start)}),
        share: settings.build_queue.fast_lane_slot_share,
        limit: Slots.effective_concurrent_agent_limit(state),
        occupied: occupied_ids(state.running)
      }

      case WorkflowEngine.expedite_dispatch(issue.id, request, server) do
        {:ok, %{"mode" => "expedite", "work" => work}} -> {:ok, %{issue | expedite_work: work}}
        {:ok, %{"mode" => "held", "running" => running, "cap" => cap}} -> {:held, {:fast_lane_share, running, cap}}
        _ -> {:ok, %{issue | expedite_work: nil}}
      end
    else
      {:ok, %{issue | expedite_work: nil}}
    end
  end

  # Paused expedite workers can wake in place, so retain their lane admission
  # while the worker exists. Their ordinary fleet reservation follows Slots.
  defp occupied_ids(running) do
    for {id, entry} <- running,
        is_binary(id) and Map.get(entry, :fast_lane) != false,
        State.active_running_entry?(entry) or State.paused_running_entry?(entry),
        do: id
  end

  @spec check_pr(String.t(), term(), Path.t() | nil, String.t() | nil, keyword()) :: :ok | {:error, term()}
  def check_pr(id, pr, workspace, worker_host, opts \\ []) do
    server = Keyword.get(opts, :workflow_engine, Aiur.Project.via(WorkflowEngine))

    case WorkflowEngine.show(id, server) do
      {:ok, %{"fast_lane" => %{"mode" => "expedite"}}} ->
        evidence = pull_request_evidence(id, pr, workspace, worker_host, opts)

        case WorkflowEngine.expedite_pr(id, evidence, server) do
          {:ok, _result} -> :ok
          {:error, reason} -> {:error, {:expedite_pr_evidence_not_persisted, reason}}
        end

      _ordinary ->
        :ok
    end
  end

  defp pull_request_evidence(id, %{"head" => %{"sha" => head}, "base" => %{"sha" => base}} = pr, workspace, worker_host, opts) do
    fetch_issue = Keyword.get(opts, :expedite_issue_fetcher, &Tracker.fetch_issue_states_by_ids/1)

    with true <- sha?(head) and sha?(base),
         {:ok, [%Issue{id: ^id, labels: issue_labels}]} <- fetch_issue.([id]),
         {:ok, settings} <- Config.settings(),
         {:ok, paths, additions, deletions} <- diff(workspace, worker_host, base, head) do
      pr_labels = for %{"name" => name} <- pr["labels"] || [], is_binary(name), do: name

      %{
        head: head,
        paths: paths,
        additions: additions,
        deletions: deletions,
        labels: issue_labels,
        pr_labels: pr_labels,
        full_ci: full_ci?(issue_labels ++ pr_labels, paths, settings)
      }
    else
      _ -> %{head: head}
    end
  end

  defp pull_request_evidence(_id, _pr, _workspace, _worker_host, _opts), do: nil

  defp diff(workspace, worker_host, base, head) when is_binary(workspace) do
    args = ["diff", "--numstat", "-z", "--no-renames", "--no-ext-diff", "--no-textconv", "#{base}...#{head}", "--"]

    case diff_result(workspace, worker_host, args) do
      {output, 0} ->
        output
        |> :binary.split(<<0>>, [:global, :trim])
        |> Enum.reduce_while({:ok, [], 0, 0}, &add_file/2)

      _ ->
        :error
    end
  end

  defp diff(_workspace, _worker_host, _base, _head), do: :error

  defp diff_result(workspace, nil, args), do: System.cmd("git", ["-C", workspace | args], stderr_to_stdout: true)

  defp diff_result(workspace, worker_host, args) do
    assignment = Remote.remote_shell_assign("expedite_workspace", workspace)
    command = Enum.map_join(args, " ", &Shell.escape/1)

    case Remote.run_remote_command(worker_host, assignment <> "\ngit -C \"$expedite_workspace\" " <> command, 5_000) do
      {:ok, result} -> result
      _ -> :error
    end
  end

  defp add_file(row, {:ok, paths, additions, deletions}) do
    with [added, rest] <- :binary.split(row, "\t"),
         [deleted, path] <- :binary.split(rest, "\t"),
         {added, ""} <- Integer.parse(added),
         {deleted, ""} <- Integer.parse(deleted),
         true <- String.valid?(path) do
      {:cont, {:ok, [path | paths], additions + added, deletions + deleted}}
    else
      _ -> {:halt, :error}
    end
  end

  defp sha?(sha), do: is_binary(sha) and Regex.match?(~r/\A[0-9a-f]{40}\z/, sha)
  defp full_ci?(labels, paths, settings), do: MergePolicy.requires_full_ci?(labels, paths, settings.merge_policy)
end
