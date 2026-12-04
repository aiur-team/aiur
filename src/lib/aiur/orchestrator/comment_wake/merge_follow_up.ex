defmodule Aiur.Orchestrator.CommentWake.MergeFollowUp do
  @moduledoc false

  alias Aiur.{Commands, Issue, PostDeployChecklist, RecentMerge, Signal, Tracker}
  alias Aiur.Commands.OutcomeGate
  alias Aiur.Orchestrator.{State, TrackerTasks}

  @spec schedule(State.t(), String.t() | integer(), map() | nil, keyword()) :: State.t()
  def schedule(state, identifier, entry, opts) do
    identifier = to_string(identifier)
    number = opts[:pr_number]

    if is_integer(number) do
      issue = opts[:completed_issue] || (entry || %{})[:issue]

      TrackerTasks.run(
        state,
        {:merge_follow_up, {identifier, number}},
        fn -> create(identifier, issue, opts) end,
        fn current, result ->
          report(identifier, number, result, opts)
          current
        end
      )
    else
      state
    end
  end

  defp create(identifier, issue, opts) do
    with {:ok, issue} <- issue_evidence(identifier, issue, opts) do
      {checks, check_error} = checks(identifier, opts)
      {outcome?, outcome_error} = outcome(issue, opts)
      write_result = submit(issue, opts[:pr_number], checks, outcome?, opts)
      Enum.reject([check_error, outcome_error, write_result], &(&1 == :ok))
    end
  end

  defp issue_evidence(_identifier, %Issue{} = issue, _opts), do: {:ok, issue}

  defp issue_evidence(identifier, _issue, opts) do
    fetch = Keyword.get(opts, :follow_up_issue_fun, &Tracker.fetch_issue_states_by_ids/1)

    case safe_read(fn -> fetch.([identifier]) end) do
      {:ok, [%Issue{} = issue]} -> {:ok, issue}
      result -> {:error, {:ticket_evidence, result}}
    end
  end

  defp checks(identifier, opts) do
    status = Keyword.get(opts, :post_deploy_checklist_status_fun, &PostDeployChecklist.status/0)
    list = Keyword.get(opts, :post_deploy_checks_fun, &PostDeployChecklist.list/0)
    body_checks = Enum.uniq(checks_from_merge(opts))

    case safe_read(fn -> read_checklist(status, list) end) do
      rows when is_list(rows) ->
        rows = Enum.filter(rows, &(&1["ticket"] == identifier))
        pending = for row <- rows, is_nil(row["done_at"]), do: check_text(row)
        recorded = for row <- rows, row["pr_number"] == opts[:pr_number], do: check_text(row)
        {Enum.uniq(pending ++ (body_checks -- recorded)), :ok}

      _ ->
        {body_checks, {:error, :post_deploy_checklist_unavailable}}
    end
  end

  defp checks_from_merge(opts) do
    merge = opts[:recent_merge] || %{}

    cond do
      is_list(opts[:post_deploy_checks]) -> opts[:post_deploy_checks]
      is_binary(opts[:pr_body]) -> RecentMerge.post_deploy_checks(opts[:pr_body])
      Map.get(merge, :post_deploy_checks, []) != [] -> merge.post_deploy_checks
      true -> RecentMerge.post_deploy_checks(Map.get(merge, :summary))
    end
  end

  defp read_checklist(status, list) do
    with :ok <- status.(), do: list.()
  end

  defp check_text(%{"text" => text, "operator" => operator}) when is_binary(operator),
    do: "#{text} (operator: #{operator})"

  defp check_text(%{"text" => text}), do: text

  defp outcome(issue, opts) do
    if "creator-facing" in (issue.labels || []) do
      read = Keyword.get(opts, :outcome_decisions_fun, fn -> Commands.dispatch_decisions(Commands.default_store(), 1_000) end)

      case safe_read(read) do
        decisions when is_list(decisions) ->
          {not OutcomeGate.outcome_confirmed?(issue.labels, issue.identifier, decisions), :ok}

        _ ->
          {true, {:error, :outcome_store_unavailable}}
      end
    else
      {false, :ok}
    end
  end

  defp submit(_issue, _number, [], false, _opts), do: :ok

  defp submit(issue, number, checks, outcome?, opts) do
    request = Keyword.get(opts, :request_follow_up_fun, &Commands.request/2)

    instructions =
      if outcome?,
        do: ["Record whether the delivered work meets the creator's acceptance criteria and include the reason." | checks],
        else: checks

    payload = %{
      source_id: "merge-follow-up:#{number}",
      question: "What is the outcome of the follow-up for ticket ##{issue.identifier} after PR ##{number} merged?",
      blocking: false,
      authority: if(outcome?, do: :human_required, else: :supervisor_allowed),
      audience: if(outcome?, do: :creator, else: :executor),
      context: %{
        authority_basis: if(outcome?, do: "product"),
        long_context_markdown: instructions |> Enum.map_join("\n", &("- " <> &1)) |> String.slice(0, 19_000)
      }
    }

    case safe_read(fn -> request.(payload, ticket: Map.take(issue, [:identifier, :title, :url]), requester: %{kind: :executor, executor_id: "merge-follow-up"}) end) do
      {:ok, _} -> :ok
      result -> {:error, {:command_write, result}}
    end
  end

  defp safe_read(read) do
    read.()
  rescue
    _ -> :unavailable
  catch
    :exit, _ -> :unavailable
  end

  defp report(_identifier, _number, [], _opts), do: :ok

  defp report(identifier, number, errors, opts) do
    emit = Keyword.get(opts, :emit_alert_fun, &Signal.alert/2)

    emit.("ticket.#{identifier}.agent.attention.merge_follow_up_unavailable",
      issue: identifier,
      message: "PR ##{number} completed ticket ##{identifier} with unavailable follow-up evidence.",
      reason: "Review the PR and its outcome or post-deploy checks. Follow-up reconciliation reported #{inspect(errors, limit: 8, printable_limit: 300)}.",
      needs_attention: true,
      severity: "warning",
      central: true
    )
  end
end
