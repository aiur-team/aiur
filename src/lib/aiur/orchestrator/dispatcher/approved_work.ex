# Cohesion: gathers the three kinds of approved work and renders them as one prompt section.
defmodule Aiur.Orchestrator.Dispatcher.ApprovedWork do
  @moduledoc """
  Tells a worker which work on its ticket and related tickets is already approved.

  Related tickets are the ticket's blockers and the `#N` references in its body.
  Off unless `approved_work.enabled` is set or the ticket is a trial ticket.
  """

  require Logger

  alias Aiur.{Commands, Config, Decision, Issue, RecentMerge, TicketBranch, Tracker}
  alias Aiur.GitHub.Client
  alias Aiur.GitHub.Config, as: GitHubConfig

  @related_limit 8
  @pull_limit 6
  @command_limit 12
  @answered [:decided, :acknowledged, :resolved]

  @doc "Returns the approved-work section, or an empty string when there is none to show."
  @spec render(Issue.t(), keyword()) :: String.t()
  def render(%Issue{identifier: identifier} = issue, opts) when is_binary(identifier) do
    sources = Keyword.get(opts, :approved_work_sources, [])

    if enabled?(identifier, sources) do
      tickets = [identifier | related(issue)]

      [heads(tickets, sources), designs(issue, tickets, sources), commands(tickets, sources)]
      |> Enum.reject(&(&1 == ""))
      |> section(identifier)
    else
      ""
    end
  end

  def render(_issue, _opts), do: ""

  defp enabled?(identifier, sources) do
    case Keyword.get_lazy(sources, :settings, &settings/0) do
      %{enabled: true} -> true
      %{trial_tickets: tickets} -> identifier in tickets
      _unavailable -> false
    end
  end

  defp settings do
    case Config.settings() do
      {:ok, %{approved_work: settings}} -> settings
      _unavailable -> nil
    end
  end

  defp related(%Issue{} = issue) do
    blockers = for %{identifier: id} = blocker <- List.wrap(issue.blocked_by), is_binary(id), blocker[:cross_repo?] != true, do: id
    mentions = ~r/(?<![\w\/&])#([1-9]\d*)\b/ |> Regex.scan(issue.description || "") |> Enum.map(&List.last/1)

    (blockers ++ mentions) |> Enum.uniq() |> List.delete(issue.identifier) |> Enum.take(@related_limit)
  end

  defp section([], _identifier), do: ""

  defp section(parts, identifier) do
    Logger.info("Approved work added to the worker prompt for ticket #{identifier}")

    """


    ## Approved work

    This work on your ticket and its related tickets is already approved. Build on it: start from an approved head, follow an approved design and apply an answered Command.
    Do not rebuild it or ask the same question again. To re-open any of it, first write the explicit reason in the `## Agent Workpad`.

    """ <> Enum.join(parts, "\n\n")
  end

  defp heads(tickets, sources) do
    case guarded(fn -> Keyword.get(sources, :pulls, &open_pulls/0).() end) do
      {:ok, repo, pulls} ->
        approval = Keyword.get(sources, :approval, &approval/1)

        pulls
        |> Enum.flat_map(&candidate(&1, repo, tickets))
        |> Enum.sort_by(fn {ticket, _number} -> Enum.find_index(tickets, &(&1 == ticket)) end)
        |> Enum.take(@pull_limit)
        |> Enum.map(&head_line(&1, approval))
        |> Enum.reject(&is_nil/1)
        |> block("### Approved PR heads")

      _unavailable ->
        "### Approved PR heads\n\nThe open pull requests could not be loaded. Check them for an approval before you start."
    end
  end

  # Fork branches are skipped: outsiders can push to them after an approval.
  defp candidate(%{"number" => number} = pull, repo, tickets) when is_integer(number) do
    head_repo = get_in(pull, ["head", "repo", "full_name"])
    own_repo? = is_binary(head_repo) and String.downcase(head_repo) == String.downcase(repo)
    named = if own_repo?, do: named_tickets(pull, repo), else: []

    case Enum.find(tickets, &(&1 in named)) do
      nil -> []
      ticket -> [{ticket, number}]
    end
  end

  defp candidate(_pull, _repo, _tickets), do: []

  defp named_tickets(pull, repo) do
    branch_ticket = TicketBranch.ticket_id(get_in(pull, ["head", "ref"]))
    Enum.map([branch_ticket | RecentMerge.closing_issue_identifiers_in_body(pull["body"], repo)], &to_string/1)
  end

  defp head_line({ticket, number}, approval) do
    case guarded(fn -> approval.(number) end) do
      {:ok, {head, approved}} when is_binary(approved) ->
        if sha?(head) and sha?(approved), do: approved_line(ticket, number, head, approved)

      {:ok, {_head, nil}} ->
        nil

      _unavailable ->
        "- Ticket ##{ticket}, PR ##{number}: its approval could not be read. Check it before you change that work."
    end
  end

  defp approved_line(ticket, number, head, approved) do
    moved = if head == approved, do: "", else: " The PR has since moved to `#{head}`; those later commits are not approved."

    "- Ticket ##{ticket}, PR ##{number}, approved head `#{approved}`.#{moved} " <>
      "Read it with `git -C \"$workspace\" fetch origin pull/#{number}/head` then " <>
      "`git -C \"$workspace\" diff \"origin/$AIUR_BASE_BRANCH...#{approved}\"`."
  end

  defp designs(issue, [_own | related], sources) do
    {rows, note} =
      case guarded(fn -> related_issues(related, sources) end) do
        {:ok, rows} -> {Enum.filter(rows, &(&1.identifier in related)), []}
        _unavailable -> {[], ["- Related tickets could not be read. Check them for an approved design."]}
      end

    [issue | rows]
    |> Enum.filter(&("design:approved" in List.wrap(&1.labels)))
    |> Enum.flat_map(fn row ->
      ~r/^Design:[ \t]*`?([\w.\-\/]+)`?(?=\s|$)/m
      |> Regex.scan(row.description || "")
      |> Enum.map(fn [_line, path] -> "- Ticket ##{row.identifier}: `#{path}`" end)
    end)
    |> Kernel.++(note)
    |> block("### Approved designs")
  end

  defp commands(tickets, sources) do
    case guarded(fn -> Keyword.get(sources, :decisions, &decisions/0).() end) do
      decisions when is_list(decisions) ->
        decisions
        |> Enum.filter(&(&1.decision_status in @answered))
        |> Enum.map(&{Commands.override_target_ticket(&1).identifier, &1, Decision.active_answer(&1)})
        |> Enum.filter(fn {ticket, _decision, answer} -> ticket in tickets and not is_nil(answer) end)
        |> Enum.sort_by(fn {_ticket, _decision, answer} -> answer.accepted_at end, {:desc, DateTime})
        |> Enum.take(@command_limit)
        |> Enum.map(&command_line/1)
        |> wrap_commands()

      _unavailable ->
        "### Answered Commands\n\nAnswered Commands could not be loaded. Check the ticket before you ask a question."
    end
  end

  defp wrap_commands([]), do: ""

  defp wrap_commands(lines) do
    "### Answered Commands\n\n" <>
      ~s(<external-content source="aiur" author="recorded answers">\n) <> escape(Enum.join(lines, "\n")) <> "\n</external-content>"
  end

  defp escape(value), do: value |> String.replace("&", "&amp;") |> String.replace("<", "&lt;") |> String.replace(">", "&gt;")

  defp command_line({ticket, decision, answer}) do
    option = Enum.find(decision.options, &(&1.id == answer.selected_option_id))
    chosen = if option, do: option.label, else: answer.selected_option_id
    reply = [chosen, answer.custom_response] |> Enum.reject(&is_nil/1) |> Enum.join("; ")

    "- Ticket ##{ticket}: #{one_line(decision.question)} Answer: #{one_line(reply)}"
  end

  # One bounded line each, so recorded text cannot forge further rows.
  defp one_line(text), do: text |> to_string() |> String.replace(~r/\s+/u, " ") |> String.slice(0, 300)

  defp block([], _title), do: ""
  defp block(lines, title), do: title <> "\n\n" <> Enum.join(lines, "\n")

  defp sha?(value), do: is_binary(value) and Regex.match?(~r/\A[0-9a-f]{40}\z/, value)

  # A failed source must never stop a worker from getting its prompt.
  defp guarded(read) do
    read.()
  rescue
    error ->
      Logger.warning("Approved work source failed: #{Exception.message(error)}")
      :unavailable
  catch
    :exit, reason ->
      Logger.warning("Approved work source exited: #{inspect(reason)}")
      :unavailable
  end

  defp open_pulls do
    with {:ok, {owner, name}} <- repo(),
         {:ok, pulls} <- Client.fetch_open_pull_request_listing_stored([], {:max_age_ms, 60_000}, "approved_work") do
      {:ok, "#{owner}/#{name}", pulls}
    end
  end

  defp approval(number), do: Client.pull_request_approval(number, caller: "approved_work")

  defp related_issues([], _sources), do: {:ok, []}
  defp related_issues(ids, sources), do: Keyword.get(sources, :issues, &Tracker.fetch_issue_states_by_ids/1).(ids)

  defp repo do
    case String.split(GitHubConfig.repo() || "", "/") do
      [owner, name] -> {:ok, {owner, name}}
      _unconfigured -> :unavailable
    end
  end

  defp decisions, do: Commands.dispatch_decisions(Commands.default_store(), 5_000)
end
