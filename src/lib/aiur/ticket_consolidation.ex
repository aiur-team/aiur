defmodule Aiur.TicketConsolidation do
  @moduledoc """
  `aiur ticket consolidate`: folds a confirmed true duplicate into one surviving ticket.

  Running the command is the confirmation. Overlap review verdicts are advisory and never
  consolidate on their own, and partial overlap ("extend #X") is left alone.

  The survivor receives the duplicate's requirements and links to its comments, decisions and
  PRs before any dependency moves, and the duplicate is closed last. A failed step stops the
  run, so the same command can be run again.
  """

  alias Aiur.CodeHost
  alias Aiur.DecisionStore
  alias Aiur.GitHub.{Access, Client, IssueClose, IssueDependencies}
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.TicketConsolidation.Summary

  @options [:id, :other, :into, :reason, :by, :json, :error_fun, :tracker, :pulls_fun, :decisions_fun, :blocking_fun, :declare_fun, :unblock_fun, :close_fun]
  @active_states ~w(in-progress ci-wait human-review rework merging)

  @spec run(keyword()) :: 0 | 1
  def run(opts) do
    case consolidate(opts) do
      {:ok, result} ->
        IO.puts(if opts[:json], do: Jason.encode!(result), else: human(result))
        0

      {:error, reason} ->
        Keyword.get(opts, :error_fun, &IO.puts(:stderr, &1)).("aiur: " <> error(reason))
        1
    end
  end

  @doc "Consolidates tickets `:id` and `:other`, keeping `:into` when given."
  @spec consolidate(keyword()) :: {:ok, map()} | {:error, term()}
  def consolidate(opts) do
    tracker = Keyword.get(opts, :tracker, Aiur.Tracker)

    with :ok <- validate(opts),
         {:ok, first} <- ticket(tracker, opts[:id], opts),
         {:ok, second} <- ticket(tracker, opts[:other], opts),
         {:ok, survivor, duplicate} <- pick(first, second, opts[:into]),
         {:ok, comments} <- step(:comments, tracker.fetch_classified_issue_comments(duplicate.id)),
         {:ok, decisions} <- step(:decisions, Keyword.get(opts, :decisions_fun, &decisions/1).(duplicate.id)),
         {:ok, blockers} <- step(:blocked_by, tracker.blocked_by(duplicate.id)),
         {:ok, dependents} <- step(:blocking, Keyword.get(opts, :blocking_fun, &blocking/1).(duplicate.id)),
         :ok <- carry_context(tracker, survivor, duplicate, comments, decisions, opts),
         :ok <- move_edges(survivor.id, duplicate.id, blockers, dependents, opts),
         :ok <- close(tracker, survivor, duplicate, opts) do
      {:ok, %{survivor: survivor.id, duplicate: duplicate.id, blocked_by: blockers -- [survivor.id], dependents: dependents -- [survivor.id]}}
    end
  end

  defp validate(opts) do
    cond do
      Keyword.keys(opts) -- @options != [] -> {:error, :unknown_option}
      not valid_pair?(opts[:id], opts[:other]) -> {:error, :invalid_ids}
      opts[:into] not in [nil, opts[:id], opts[:other]] -> {:error, :invalid_into}
      not valid_reason?(opts[:reason]) -> {:error, :invalid_reason}
      true -> :ok
    end
  end

  defp valid_pair?(id, other), do: is_integer(id) and is_integer(other) and id > 0 and other > 0 and id != other
  defp valid_reason?(reason), do: is_binary(reason) and String.trim(reason) != "" and String.length(reason) <= 500

  defp ticket(tracker, number, opts) do
    id = Integer.to_string(number)

    with {:ok, closure} <- step(:read, tracker.issue_closure(id, 1)),
         {:ok, [issue | _]} <- step(:read, tracker.fetch_issue_states_by_ids([id])),
         {:ok, pulls} <- step(:pull_requests, Keyword.get(opts, :pulls_fun, &pulls/1).(id)) do
      {:ok, %{id: id, number: number, issue: issue, pulls: pulls, closure: closure}}
    else
      {:ok, []} -> {:error, {:not_found, id}}
      error -> error
    end
  end

  # The ticket with an open PR keeps the most work, then the one already being worked, then the older one.
  defp pick(first, second, into) do
    [survivor, duplicate] =
      case into do
        nil -> Enum.sort_by([first, second], &{!open_pull?(&1), &1.issue.state not in @active_states, &1.number})
        number -> Enum.sort_by([first, second], &(&1.number != number))
      end

    cond do
      not survivor.closure.open? -> {:error, {:closed, survivor.id}}
      # A rerun after the close succeeded still has to finish the state label.
      not duplicate.closure.open? and duplicate.closure.state_reason != "duplicate" -> {:error, {:closed, duplicate.id}}
      true -> {:ok, survivor, duplicate}
    end
  end

  defp open_pull?(ticket), do: Enum.any?(ticket.pulls, &(&1.state == :open))

  defp carry_context(tracker, survivor, duplicate, comments, decisions, opts) do
    marker = Summary.marker(duplicate.id)

    with {:ok, existing} <- step(:comments, tracker.fetch_classified_issue_comments(survivor.id)) do
      if Enum.any?(existing, &String.contains?(&1["body"] || "", marker)),
        do: :ok,
        else: step(:summary, tracker.create_comment(survivor.id, Summary.build(duplicate, comments, decisions, opts)))
    end
  end

  # The survivor's own edge to the duplicate goes first so it cannot read as a cycle.
  # Elsewhere the new edge is written before the old one is removed, so no dependent is left unheld.
  defp move_edges(survivor, duplicate, blockers, dependents, opts) do
    declare = Keyword.get(opts, :declare_fun, &IssueDependencies.declare/2)
    unblock = Keyword.get(opts, :unblock_fun, &IssueDependencies.unblock/2)

    own = for ^survivor <- dependents, do: {unblock, survivor, duplicate}
    inherited = for blocker <- blockers, blocker != survivor, do: {declare, survivor, blocker}
    moved = Enum.flat_map(dependents -- [survivor], &[{declare, &1, survivor}, {unblock, &1, duplicate}])

    Enum.reduce_while(own ++ inherited ++ moved, :ok, &write_edge/2)
  end

  defp write_edge({write, dependent, blocker}, :ok) do
    case write.(dependent, blocker) do
      {:ok, _} -> {:cont, :ok}
      {:error, reason} -> {:halt, {:error, {:dependencies, reason}}}
    end
  end

  defp close(tracker, survivor, duplicate, opts) do
    close = Keyword.get(opts, :close_fun, &IssueClose.as_duplicate/1)

    with :ok <- announce(tracker, survivor, duplicate),
         :ok <- step(:close, close.(duplicate.id)) do
      step(:state, TicketTransition.write_state(duplicate.id, "cancelled", writer: :ticket_consolidation, tracker: tracker))
    end
  end

  defp announce(tracker, survivor, %{closure: %{open?: true}} = duplicate),
    do: step(:link, tracker.create_comment(duplicate.id, "Closed as duplicate of ##{survivor.id}. Its requirements and links were copied there."))

  defp announce(_tracker, _survivor, _closed), do: :ok

  defp pulls(id) do
    with {:ok, open} <- CodeHost.fetch_open_pull_requests_for_branch(id),
         {:ok, latest} <- Aiur.Tracker.ticket_pull_request(id) do
      open = Enum.map(open, &%{number: &1["number"] || &1[:number], state: :open})
      {:ok, Enum.uniq_by(open ++ delivered(latest), & &1.number)}
    end
  end

  defp delivered(%{number: number, merged?: true}), do: [%{number: number, state: :merged}]
  defp delivered(%{number: number, state: state}), do: [%{number: number, state: state}]
  defp delivered(_none), do: []

  defp decisions(id) do
    {:ok, Enum.filter(DecisionStore.list(), &(to_string(&1.ticket[:identifier]) == id))}
  catch
    :exit, reason -> {:error, reason}
  end

  # Edges to other repositories share issue numbers with this one, so they are left out.
  defp blocking(id) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, issues} <- Client.fetch_blocking(id) do
      suffix = String.downcase("/#{owner}/#{repo}")
      local = Enum.filter(issues, &String.ends_with?(String.downcase(&1["repository_url"] || suffix), suffix))
      {:ok, Enum.map(local, &to_string(&1["number"]))}
    end
  end

  defp step(_name, :ok), do: :ok
  defp step(_name, {:ok, _} = ok), do: ok
  defp step(name, {:error, reason}), do: {:error, {name, reason}}

  defp human(result) do
    "Consolidated ##{result.duplicate} into ##{result.survivor}. " <>
      "Moved blockers: #{refs(result.blocked_by)}. Moved dependents: #{refs(result.dependents)}."
  end

  defp refs([]), do: "none"
  defp refs(ids), do: Enum.map_join(ids, ", ", &"##{&1}")

  defp error(:invalid_ids), do: "ticket consolidate expects two different positive ticket numbers"
  defp error(:invalid_into), do: "--into must name one of the two tickets"
  defp error(:invalid_reason), do: "--reason requires 1..500 characters"
  defp error({:closed, id}), do: "ticket ##{id} is closed; consolidation needs both tickets open"
  defp error({:not_found, id}), do: "ticket ##{id} was not found"
  defp error({step, reason}), do: "consolidation stopped at #{step}: #{inspect(reason)}; fix the cause and run it again"
  defp error(reason), do: inspect(reason)
end
