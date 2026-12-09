defmodule Aiur.AgentRunner.CiWaitTransition do
  @moduledoc false

  alias Aiur.AgentRunner.{AgentReviewHandoff, MergedHandoff, OverrideHandoff, ReworkHandoffGuard}
  alias Aiur.{Commands, Orchestrator.ReworkGate, PrePrEvidence, ReviewPolicy, Tracker}

  @spec write(map(), String.t(), String.t()) :: {:ok, map()} | {:error, term()}
  def write(coordination, issue_id, state_name) do
    with :ok <- validate_outcome_handoff(coordination, state_name),
         {:ok, draft_handoff} <- verify_pr(coordination, issue_id, state_name),
         :ok <- coordination.set_ticket_state.(issue_id, state_name) do
      {:ok, Map.merge(%{state: state_name, issue: issue_id}, draft_handoff)}
    else
      {:error, reason} -> {:error, reason}
      other -> {:error, other}
    end
  end

  defp validate_outcome_handoff(coordination, state_name) do
    labels = Map.get(coordination, :outcome_gate_labels, [])

    if Enum.any?(labels, &(&1 in ["creator-facing", "engineering-only"])) and outcome_handoff?(coordination, state_name) do
      opts = Map.get(coordination, :outcome_outage_opts, [])

      case Commands.validate_review_handoff(labels, coordination[:outcome_gate_identifier], {:current, coordination[:outcome_decisions_fun], opts}) do
        :ok -> :ok
        {:error, reason} -> {:error, {:creator_review_gate, reason}}
      end
    else
      :ok
    end
  end

  defp outcome_handoff?(_coordination, "human-review"), do: true

  defp outcome_handoff?(coordination, "ci-wait") do
    %{mode: mode} = ReviewPolicy.current(Map.get(coordination, :outcome_gate_identifier))
    mode != "legacy"
  end

  defp outcome_handoff?(_coordination, _state_name), do: false

  defp verify_pr(_coordination, _issue_id, state_name) when state_name not in ["ci-wait", "human-review"], do: {:ok, %{}}

  defp verify_pr(coordination, issue_id, state_name) do
    if Aiur.CodeHost.available?() do
      case coordination.ci_wait_pr_fetcher.(issue_id) do
        # #8102: ci-wait only wakes on CI events, which never come without a PR carrying the local work.
        {:ok, nil} when state_name == "ci-wait" -> unpublished("there is no open pull request for this ticket")
        {:ok, nil} when state_name == "human-review" -> verify_command_raised(coordination, issue_id)
        {:ok, pr} -> verify_fetched_pr(coordination, issue_id, state_name, pr)
        _unavailable -> unreadable_pr(coordination, state_name)
      end
    else
      with :ok <- AgentReviewHandoff.verify_snapshot(Map.get(coordination, :agent_review_snapshot, :skip), nil), do: receipt(coordination, nil, %{})
    end
  end

  # #8691: with no PR, human-review is only for a real operator decision, which is a raised Command.
  defp verify_command_raised(coordination, issue_id) do
    identifier = Map.get(coordination, :outcome_gate_identifier, issue_id)

    case handoff_commands(coordination, identifier) do
      [_ | _] -> receipt(coordination, nil, %{})
      [] -> merged_or_no_pr(coordination, identifier)
      :unavailable -> {:error, :handoff_commands_unavailable}
    end
  end

  # #8831: a merged linked PR is a PR; only a ticket with neither merged nor open work is "no PR".
  defp merged_or_no_pr(coordination, identifier) do
    case MergedHandoff.find(coordination, identifier) do
      {:ok, %{"number" => _}} -> receipt(coordination, nil, %{})
      _none_or_unreadable -> no_pr_review()
    end
  end

  defp handoff_commands(%{open_commands_fun: read}, identifier) when is_function(read, 1) do
    case read.([identifier]) do
      {:ok, commands} -> commands
      {:error, _reason} -> :unavailable
    end
  end

  defp handoff_commands(coordination, identifier) do
    opts = Map.get(coordination, :outcome_outage_opts, [])
    ticket = Keyword.get(opts, :ticket, %{identifier: identifier})

    case Commands.handoff_commands(ticket, Keyword.get(opts, :decision_store, Commands.default_store())) do
      :unavailable -> :unavailable
      commands -> Enum.filter(commands, &(&1.decision_status in [:open, :deferred]))
    end
  end

  defp no_pr_review do
    {:error,
     {:no_pr_for_human_review,
      "Cannot move this ticket to human-review: it has no open pull request and no open Command. " <>
        "If a transient hold (such as a GitHub budget hold with a reset time) stopped you, retry after it ends. " <>
        "Otherwise open the PR, or raise a Command if an operator decision is the real blocker."}}
  end

  defp unreadable_pr(coordination, state_name) do
    if Map.get(coordination, :agent_review_snapshot, :skip) != :skip or PrePrEvidence.required?(Tracker.project_identity()) do
      {:error, {:pr_evidence_unavailable, "Cannot move this ticket to #{state_name}: the current PR head and handoff evidence could not be read. Retry the handoff."}}
    else
      {:ok, %{}}
    end
  end

  defp verify_fetched_pr(coordination, issue_id, state_name, pr) do
    identifier = Map.get(coordination, :outcome_gate_identifier, issue_id)
    agent_review = Map.get(coordination, :agent_review_snapshot, :skip)

    with :ok <- ReworkHandoffGuard.verify_tested_head(pr, identifier, state_name),
         :ok <- AgentReviewHandoff.verify_snapshot(agent_review, pr) do
      if match?(%{"draft" => true, "number" => _}, pr) and keep_draft?(agent_review, coordination) do
        verify_draft(coordination, pr, pr["number"], state_name)
      else
        ready_receipt(coordination, pr, identifier, state_name, agent_review)
      end
    end
  end

  defp ready_receipt(coordination, pr, identifier, state_name, agent_review) do
    with :ok <- verify_handoff_publication(coordination, pr, state_name),
         :ok <- await_override_store(coordination, identifier),
         {:ok, ready_pr} <- AgentReviewHandoff.prepare(agent_review, pr, identifier, Map.get(coordination, :agent_review_opts, [])) do
      receipt(coordination, ready_pr, %{})
    end
  end

  defp await_override_store(coordination, identifier) do
    opts = Map.get(coordination, :override_handoff_opts, [])
    OverrideHandoff.await_store(identifier, opts)
  end

  defp verify_handoff_publication(coordination, pr, "ci-wait"), do: verify_published(coordination, pr)
  defp verify_handoff_publication(_coordination, _pr, _state_name), do: :ok

  defp keep_draft?({:arm, _pr}, coordination), do: not is_nil(outside_blocker(coordination))
  defp keep_draft?(_agent_review, _coordination), do: true

  # Only a local checkout root is inspected; a remote worker's path or an unreadable checkout fails open.
  defp verify_published(%{handoff_workspace: workspace}, pr) when is_binary(workspace) do
    with true <- File.exists?(Path.join(workspace, ".git")),
         {status, 0} <- System.cmd("git", ["-C", workspace, "status", "--porcelain", "-z", "--untracked-files=all"], stderr_to_stdout: true),
         {head, 0} <- System.cmd("git", ["-C", workspace, "rev-parse", "HEAD"], stderr_to_stdout: true) do
      head = String.trim(head)
      pr_head = ReworkGate.head_sha(pr)

      cond do
        unpublished_changes?(status) -> unpublished("the workspace has uncommitted or untracked changes")
        is_binary(pr_head) and String.downcase(pr_head) != String.downcase(head) -> unpublished("local HEAD #{head} is not the PR head #{pr_head}")
        true -> :ok
      end
    else
      _ -> :ok
    end
  end

  defp verify_published(_coordination, _pr), do: :ok

  defp unpublished_changes?(status) do
    status
    |> :binary.split(<<0>>, [:global, :trim_all])
    |> Enum.any?(&(not Regex.match?(~r|\A\?\? (?:[^/]+/)*core(?:\.[0-9]+)?\z|, &1)))
  end

  defp unpublished(why) do
    {:error,
     {:ci_wait_work_unpublished,
      "Cannot move this ticket to ci-wait: #{why}. CI never runs on unpublished work. Commit, push and open the PR " <>
        "(`gh pr create --base \"$AIUR_BASE_BRANCH\"`), mark it ready, then hand off again."}}
  end

  # A draft may reach a reviewer only when something outside the ticket keeps
  # it from being ready and the worker says what. It never enters ci-wait.
  defp verify_draft(coordination, pr, number, "human-review") do
    case outside_blocker(coordination) do
      nil -> {:error, {:draft_pr_cannot_enter_state, "human-review", number}}
      reason -> receipt(coordination, pr, %{draft_pull_request: number, outside_blocker: reason})
    end
  end

  defp verify_draft(_coordination, _pr, number, state_name), do: {:error, {:draft_pr_cannot_enter_state, state_name, number}}

  defp outside_blocker(coordination) do
    case Map.get(coordination, :outside_blocker) do
      reason when is_binary(reason) -> if String.trim(reason) == "", do: nil, else: String.trim(reason)
      _ -> nil
    end
  end

  defp receipt(coordination, pr, draft_handoff) do
    result =
      case Map.get(coordination, :worker_handoff_receipt) do
        callback when is_function(callback, 1) -> callback.(pr)
        _ -> :ok
      end

    case result do
      :ok -> {:ok, draft_handoff}
      other -> other
    end
  end
end
