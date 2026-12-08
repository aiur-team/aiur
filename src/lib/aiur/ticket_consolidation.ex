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
  alias Aiur.GitHub.{Access, Client, Config, IssueClose, IssueDependencies, ReferencingPullRequests}
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.TicketConsolidation.Summary

  @options [:id, :other, :into, :reason, :by, :json, :error_fun, :tracker, :pulls_fun, :decisions_fun, :blocking_fun, :declare_fun, :unblock_fun, :close_fun]
  @active_states ~w(in-progress ci-wait human-review rework merging)
  @trusted ~w(OWNER MEMBER COLLABORATOR)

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
         {:ok, decisions} <- step(:decisions, Keyword.get(opts, :decisions_fun, &decisions/1).(duplicate.id)),
         {:ok, blockers} <- step(:blocked_by, tracker.blocked_by(duplicate.id)),
         {:ok, dependents} <- step(:blocking, Keyword.get(opts, :blocking_fun, &blocking(&1, opts)).(duplicate.id)),
         :ok <- carry_context(tracker, survivor, duplicate, decisions, opts),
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
         {:ok, pulls} <- step(:pull_requests, Keyword.get(opts, :pulls_fun, &pulls/1).(id)),
         {:ok, comments} <- step(:comments, tracker.fetch_classified_issue_comments(id)) do
      {:ok, %{id: id, number: number, issue: issue, pulls: pulls, closure: closure, comments: comments}}
    else
      {:ok, []} -> {:error, {:not_found, id}}
      error -> error
    end
  end

  # The ticket with an open PR keeps the most work, then the one already being worked, then the older one.
  defp pick(first, second, into) do
    [survivor, duplicate] =
      case into || summarized(first, second) do
        nil -> Enum.sort_by([first, second], &{!open_pull?(&1), &1.issue.state not in @active_states, &1.number})
        number -> Enum.sort_by([first, second], &(&1.number != number))
      end

    cond do
      not survivor.closure.open? -> {:error, {:closed, survivor.id}}
      # A rerun after the close succeeded still has to finish the state label.
      not duplicate.closure.open? and not closed_into?(survivor, duplicate) -> {:error, {:closed, duplicate.id}}
      true -> {:ok, survivor, duplicate}
    end
  end

  # An earlier partial run already chose: keep the ticket that holds the other's summary.
  defp summarized(first, second) do
    cond do
      summary?(first, second) -> first.number
      summary?(second, first) -> second.number
      true -> nil
    end
  end

  # A duplicate closed by someone else, or into another ticket, has no summary on this survivor.
  defp closed_into?(survivor, duplicate), do: duplicate.closure.state_reason == "duplicate" and summary?(survivor, duplicate)

  defp summary?(holder, other), do: posted?(holder, Summary.marker(other.id))

  # Only a trusted author's comment counts, so an outside one cannot suppress a write.
  # A GitHub App posts without a repository association, so the daemon's own login counts too.
  defp posted?(ticket, text), do: Enum.any?(ticket.comments, &(trusted?(&1) and String.contains?(&1["body"] || "", text)))

  defp trusted?(comment) do
    login = get_in(comment, ["user", "login"])
    daemon = Config.daemon_account()

    comment["author_association"] in @trusted or
      (is_binary(login) and is_binary(daemon) and String.downcase(login) == String.downcase(daemon))
  end

  defp open_pull?(ticket), do: Enum.any?(ticket.pulls, &(&1.state == :open))

  defp carry_context(tracker, survivor, duplicate, decisions, opts) do
    if summary?(survivor, duplicate),
      do: :ok,
      else: step(:summary, tracker.create_comment(survivor.id, Summary.build(duplicate, decisions, opts)))
  end

  # Edges between the two tickets go first so they cannot read as a cycle.
  # Elsewhere the new edge is written before the old one is removed, so no dependent is left unheld.
  defp move_edges(survivor, duplicate, blockers, dependents, opts) do
    declare = Keyword.get(opts, :declare_fun, &IssueDependencies.declare/2)
    unblock = Keyword.get(opts, :unblock_fun, &IssueDependencies.unblock/2)

    own = for ^survivor <- dependents, do: {unblock, survivor, duplicate}
    reverse = for ^survivor <- blockers, do: {unblock, duplicate, survivor}
    inherited = for blocker <- blockers, blocker != survivor, do: {declare, survivor, blocker}
    moved = Enum.flat_map(dependents -- [survivor], &[{declare, &1, survivor}, {unblock, &1, duplicate}])

    Enum.reduce_while(own ++ reverse ++ inherited ++ moved, :ok, &write_edge/2)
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

  defp announce(tracker, survivor, %{closure: %{open?: true}} = duplicate) do
    link = "Closed as duplicate of ##{survivor.id}."

    # A rerun after a failed close must not repeat the link.
    if posted?(duplicate, link),
      do: :ok,
      else: step(:link, tracker.create_comment(duplicate.id, link <> " Its requirements and links were copied there."))
  end

  defp announce(_tracker, _survivor, _closed), do: :ok

  defp pulls(id) do
    with {:ok, open} <- CodeHost.fetch_open_pull_requests_for_branch(id),
         {:ok, referencing} <- ReferencingPullRequests.list(id) do
      own = Enum.map(open, &%{number: &1["number"], state: :open})
      # Only the ticket's own branch counts as its open work; another open PR may just mention it.
      mentioned = Enum.map(referencing, &if(&1.state == :open, do: %{&1 | state: :referenced}, else: &1))
      {:ok, Enum.uniq_by(own ++ mentioned, & &1.number)}
    end
  end

  defp decisions(id) do
    {:ok, Enum.filter(DecisionStore.list(), &(to_string(&1.ticket[:identifier]) == id))}
  catch
    :exit, reason -> {:error, reason}
  end

  # Edges to other repositories share issue numbers with this one, so they are left out.
  defp blocking(id, opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, issues} <- Client.fetch_blocking(id) do
      suffix = String.downcase("/#{owner}/#{repo}")
      local = Enum.filter(issues, &String.ends_with?(String.downcase(&1["repository_url"] || suffix), suffix))
      warn_external(issues -- local, opts)
      {:ok, Enum.map(local, &to_string(&1["number"]))}
    end
  end

  defp warn_external([], _opts), do: :ok

  defp warn_external(external, opts) do
    urls = Enum.map_join(external, ", ", & &1["html_url"])
    Keyword.get(opts, :error_fun, &IO.puts(:stderr, &1)).("aiur: dependents in other repositories were not moved: " <> urls)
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
  defp error({:blocked_by, :external_edge}), do: "the duplicate has a blocker in another repository; move it to the other ticket and remove it by hand, then run this again"
  defp error({step, reason}), do: "consolidation stopped at #{step}: #{inspect(reason)}; fix the cause and run it again"
  defp error(reason), do: inspect(reason)
end
