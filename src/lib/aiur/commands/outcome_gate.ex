defmodule Aiur.Commands.OutcomeGate do
  @moduledoc """
  Shared rules for creator review handoffs and recorded outcomes.

  A ticket opts into creator review by carrying the `creator-facing` label. A
  handoff then requires an open Command routed to the creator. `engineering-only`
  tickets instead require an open Executor-only Command. After merge, the issue
  reaches `done` independently of the outcome Command. This releases dependent
  tickets immediately and leaves the Command available for either the creator
  or Executor to record the outcome. A later request for changes must become
  separate follow-up work; it must not reopen this blocker.

  Outcome Commands are audit records, not merge blockers. Epic child and
  follow-up evidence remains a closure gate; unavailable relationship data must
  be retried rather than guessed complete.
  """

  alias Aiur.Commands.Routing.Policy
  alias Aiur.DecisionStore.Reads
  alias Aiur.Project.Context, as: ProjectContext
  alias Aiur.Signal.StoreOutage

  @creator_label "creator-facing"
  @engineering_label "engineering-only"
  @open_statuses [:open, :deferred, :expired]
  @confirmed_statuses [:decided, :resolved]
  @authorized_actors [:operator, :operator_relayed, :executor]

  @type related_issue :: %{required(:state) => String.t(), optional(:triaged?) => boolean()}

  @doc "Validates the requested review audience against an actionable Command for this ticket."
  @spec validate_handoff(Enumerable.t(), String.t() | nil, [map()] | {:current, function() | nil, keyword()}) :: :ok | {:error, atom()}
  def validate_handoff(labels, identifier, {:current, read, opts}), do: validate_current_handoff(labels, identifier, read, opts)

  def validate_handoff(labels, identifier, decisions)
      when is_list(labels) and is_list(decisions) do
    cond do
      @creator_label in labels and not open_creator_command?(decisions, identifier) ->
        {:error, :missing_actionable_creator_command}

      @engineering_label in labels and not open_executor_command?(decisions, identifier) ->
        {:error, :missing_executor_command}

      true ->
        :ok
    end
  end

  def validate_handoff(_labels, _identifier, _decisions),
    do: {:error, :outcome_evidence_unavailable}

  defp validate_current_handoff(labels, identifier, read, opts) do
    ticket = Keyword.get(opts, :ticket, %{identifier: identifier})
    read = read || fn -> Reads.handoff_commands(ticket, Keyword.get(opts, :decision_store, Aiur.DecisionStore)) end
    result = validate_handoff(labels, identifier, read_current(read))
    unavailable? = result == {:error, :outcome_evidence_unavailable}
    key = {:outcome, ProjectContext.current_id()}

    if Keyword.get(opts, :release_unavailable?, true) and StoreOutage.release?(key, unavailable?, opts), do: :ok, else: result
  end

  defp read_current(read) do
    read.()
  rescue
    _error -> :unavailable
  catch
    :exit, _reason -> :unavailable
  end

  @doc "Whether an opted-in creator ticket has a confirmed outcome with reason and authorized actor."
  @spec outcome_confirmed?(Enumerable.t(), String.t() | nil, [map()]) :: boolean()
  def outcome_confirmed?(labels, identifier, decisions)
      when is_list(labels) and is_list(decisions) do
    @creator_label not in labels or
      Enum.any?(for_ticket(decisions, identifier), &confirmed_outcome?/1)
  end

  def outcome_confirmed?(_labels, _identifier, _decisions), do: false

  @doc "Closure remains held when any child/follow-up is open or lacks explicit triage."
  @spec related_work_complete?([related_issue()], [related_issue()]) :: boolean()
  def related_work_complete?(children, followups) when is_list(children) and is_list(followups) do
    Enum.all?(children, &(closed?(&1) and triaged?(&1))) and
      Enum.all?(followups, &(closed?(&1) and triaged?(&1)))
  end

  def related_work_complete?(_children, _followups), do: false

  @doc "Reads explicit numeric child and follow-up references from an epic issue body."
  @spec related_issue_ids(term()) ::
          {:ok, %{children: [String.t()], followups: [String.t()]}}
          | {:error, :missing_epic_children | :invalid_epic_references}
  def related_issue_ids(body) when is_binary(body) do
    fields =
      body
      |> String.split("\n")
      |> Enum.reduce(%{}, &related_issue_field/2)

    children = Map.get(fields, "children", [])
    followups = Map.get(fields, "follow-ups", [])

    cond do
      children == [] -> {:error, :missing_epic_children}
      Map.get(fields, :invalid, false) -> {:error, :invalid_epic_references}
      true -> {:ok, %{children: children, followups: followups}}
    end
  end

  def related_issue_ids(_body), do: {:error, :missing_epic_children}

  @doc "Returns the merged ticket target; pending outcomes remain in Commands, not worker state."
  @spec merge_target(Enumerable.t(), String.t() | nil, [map()], [map()]) :: String.t()
  def merge_target(_labels, _identifier, _decisions, _post_deploy_checks \\ []), do: "done"

  defp open_creator_command?(decisions, identifier) do
    Enum.any?(for_ticket(decisions, identifier), fn decision ->
      open?(decision) and (Policy.needs_you?(decision) or pending_creator_route?(decision))
    end)
  end

  # The request can be accepted before routing records its first delivery state.
  defp pending_creator_route?(%{route_state: nil, audience: :creator}), do: true
  defp pending_creator_route?(%{route_state: nil, audience: nil, authority: :human_required}), do: true
  defp pending_creator_route?(_decision), do: false

  defp open_executor_command?(decisions, identifier) do
    Enum.any?(for_ticket(decisions, identifier), fn decision ->
      open?(decision) and Policy.executor_audience?(decision)
    end)
  end

  defp for_ticket(decisions, identifier) when is_binary(identifier) do
    Enum.filter(decisions, fn decision ->
      case Map.get(decision, :ticket) || Map.get(decision, "ticket") do
        %{} = ticket -> (Map.get(ticket, :identifier) || Map.get(ticket, "identifier")) == identifier
        _ -> false
      end
    end)
  end

  defp for_ticket(_decisions, _identifier), do: []

  defp open?(%{decision_status: status}) when status in @open_statuses, do: true

  defp open?(%{"decision_status" => status}) when status in ["open", "deferred", "expired"],
    do: true

  defp open?(_decision), do: false

  defp confirmed_outcome?(%{decision_status: status, answer: answer})
       when status in @confirmed_statuses and not is_nil(answer), do: authorized_answer?(answer)

  defp confirmed_outcome?(%{"decision_status" => status, "answer" => answer})
       when status in ["decided", "resolved"] and is_map(answer), do: authorized_answer?(answer)

  defp confirmed_outcome?(_decision), do: false

  defp authorized_answer?(answer) do
    actor = Map.get(answer, :actor) || Map.get(answer, "actor") || %{}
    actor_kind = Map.get(actor, :kind) || Map.get(actor, "kind")

    reason =
      Map.get(answer, :rationale) || Map.get(answer, "rationale") ||
        Map.get(answer, :custom_response) || Map.get(answer, "custom_response")

    actor_kind in @authorized_actors and is_binary(reason) and String.trim(reason) != ""
  end

  defp closed?(%{state: state}), do: closed_state?(state)
  defp closed?(%{"state" => state}), do: closed_state?(state)
  defp closed?(_issue), do: false

  defp closed_state?(state) when is_binary(state),
    do: String.downcase(state) in ["closed", "done", "completed"]

  defp closed_state?(_state), do: false

  defp triaged?(%{triaged?: true}), do: true
  defp triaged?(%{"triaged?" => true}), do: true
  defp triaged?(_issue), do: false

  defp related_issue_field(line, fields) do
    case Regex.run(~r/^\s*(Children|Follow-ups):\s*(.*?)\s*$/i, line) do
      [_, key, raw] ->
        refs = Regex.scan(~r/#([1-9][0-9]*)/, raw, capture: :all_but_first) |> List.flatten()

        remainder =
          Regex.replace(~r/#([1-9][0-9]*)/, raw, "") |> String.replace([",", " ", "\t"], "")

        fields
        |> Map.put(String.downcase(key), Enum.uniq(refs))
        |> Map.put(:invalid, Map.get(fields, :invalid, false) or remainder != "")

      _ ->
        fields
    end
  end
end
