defmodule Aiur.DecisionRevisionDispatch do
  @moduledoc """
  Fresh target-state gate for corrective Decision revision delivery.

  The gate reuses the orchestrator dispatch revalidation seam but narrows the
  semantic `no_longer_applicable` result to fresh missing or terminal targets.
  Paused, blocked, or otherwise non-routable non-terminal work proceeds to the
  existing OperatorMessages capability/wake gates instead of being mistaken
  for a permanent outcome.
  """

  alias Aiur.Commands
  alias Aiur.Commands.{DeliveryTarget, NativeAnswer, Overrides}
  alias Aiur.{Decision, DecisionAnswer, DecisionAttention, DecisionRevision, DecisionStore, Issue, Tracker}

  @max_message_chars 7_800

  @type result ::
          {:ok, Issue.t()}
          | {:no_longer_applicable, :missing | {:terminal, String.t() | nil}}
          | {:error, term()}

  @doc "Refresh the target represented by a durable Decision ticket."
  @spec revalidate_target(map(), keyword()) :: result()
  def revalidate_target(decision, opts \\ []) when is_map(decision) and is_list(opts) do
    with {:ok, issue} <- target_issue(decision),
         {:ok, issue_fetcher} <- issue_fetcher(opts),
         {:ok, terminal_states} <- terminal_states(opts),
         {:ok, revalidate_fun} <- revalidate_fun(opts) do
      issue
      |> revalidate_fun.(issue_fetcher, terminal_states)
      |> classify_revalidation(terminal_states)
    end
  end

  @doc "Refresh and send one corrective revision through OCC-3's correlated queue path."
  @spec dispatch(Decision.t(), keyword()) ::
          {:ok, map()} | {:no_longer_applicable, term()} | {:error, term()}
  def dispatch(%Decision{} = decision, opts \\ []) when is_list(opts) do
    with %DecisionRevision{} = revision <- List.last(decision.revisions),
         ticket <- Overrides.target_ticket(decision),
         :ok <- recheck_override(decision, opts),
         {:ok, %Issue{} = target} <- revalidate_target(%{decision | ticket: ticket}, opts) do
      send_revision(decision, revision, target, opts)
    else
      nil -> {:error, :revision_missing}
      {:no_longer_applicable, _reason} = outcome -> outcome
      {:error, _reason} = error -> error
    end
  end

  defp recheck_override(%{overrides: []}, _opts), do: :ok

  defp recheck_override(decision, opts) do
    case DecisionStore.recheck_override_delivery(decision.decision_id, decision.active_action_id, Keyword.get(opts, :store, Commands.default_store())) do
      :ok -> :ok
      {:error, reason} -> {:error, {:override_delivery_deferred, reason}}
    end
  end

  @doc "Projects one durable, open parent follow-up into DecisionAttention."
  @spec project_follow_up(Decision.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def project_follow_up(%Decision{} = decision, action_id, opts \\ []) when is_binary(action_id) do
    with %{handled_at: nil} = follow_up <- Map.get(decision.revision_follow_ups, action_id),
         {:ok, issue} <- target_issue(decision),
         {:ok, opener} <- attention_opener(opts) do
      server = Keyword.get(opts, :attention_server, DecisionAttention)
      opener.(server, issue, nil, nil, follow_up.slug, follow_up.question)
    else
      nil -> {:error, :follow_up_not_required}
      %{handled_at: %DateTime{}} -> :ok
      {:error, _reason} = error -> error
    end
  end

  @doc "Clears the reminder projection after its parent handled fact is durable."
  @spec resolve_follow_up(Decision.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def resolve_follow_up(%Decision{} = decision, action_id, opts \\ []) when is_binary(action_id) do
    with %{handled_at: %DateTime{}, slug: slug} <- Map.get(decision.revision_follow_ups, action_id),
         {:ok, issue} <- target_issue(decision),
         {:ok, resolver} <- attention_resolver(opts) do
      server = Keyword.get(opts, :attention_server, DecisionAttention)
      resolver.(server, issue, slug)
    else
      nil -> {:error, :follow_up_not_required}
      %{handled_at: nil} -> {:error, :follow_up_not_handled}
      {:error, _reason} = error -> error
    end
  end

  @doc "Render a bounded corrective envelope without claiming prior effects changed."
  @spec render(Decision.t()) :: String.t()
  def render(%Decision{} = decision) do
    revision = List.last(decision.revisions)
    answer = revision.answer

    header = """
    Durable Decision revision for ticket #{Overrides.target_ticket(decision).identifier}
    Decision: #{decision.decision_id}
    Request version: #{revision.decision_version}
    Revision sequence: #{revision.sequence}
    Revision action: #{revision.action_id}
    Prior action: #{revision.prior_action_id}
    Revised by: #{answer.actor.kind}:#{answer.actor.id || "unknown"}
    Question: #{decision.question}
    Reason: #{revision.reason}
    """

    footer = """

    This is corrective, append-only direction. Inspect the current workspace and target state before following it; earlier instructions may already have taken effect.
    After observing it, emit `decision.acknowledged` with decision_id `#{decision.decision_id}`, action_id `#{revision.action_id}`, and expected_version #{revision.decision_version}.
    When the revised work is complete, emit `decision.resolved` with the same correlation fields.
    """

    bounded_join(header, NativeAnswer.render(decision, answer) || response_text(decision, answer), footer)
  end

  defp send_revision(decision, revision, target, opts) do
    attempt_id = Keyword.fetch!(opts, :attempt_id)
    retry_failed = Keyword.get(opts, :retry_failed, false)
    server = Keyword.get(opts, :operator_messages)
    send_fun = Keyword.get(opts, :send_fun, &send_through_target/3)

    correlation = %{
      decision_id: decision.decision_id,
      decision_version: revision.decision_version,
      action_id: revision.action_id,
      attempt_id: attempt_id,
      prior_action_id: revision.prior_action_id,
      revision_sequence: revision.sequence,
      actor: revision.answer.actor,
      answer_content_hash: revision.answer.content_hash
    }

    correlation =
      if target.identifier != decision.ticket.identifier,
        do: Map.put(correlation, :target_issue_identifier, target.identifier),
        else: correlation

    payload = %{
      kind: :text,
      body: render(decision),
      delivery_policy: :interrupt,
      fallback: :queue_next,
      action_id: revision.action_id,
      correlation: NativeAnswer.correlate(decision, revision.answer, correlation),
      retry_failed: retry_failed,
      persist_across_restart?: true
    }

    with {:ok, identifier} <- target_identifier(target) do
      send_fun.(server, identifier, payload)
    end
  end

  defp response_text(decision, %DecisionAnswer{selected_option_id: option_id, custom_response: custom}) when is_binary(option_id) do
    label =
      decision.options
      |> Enum.find(&(&1.id == option_id))
      |> case do
        nil -> "unknown option"
        option -> option.label
      end

    "Replacement option `#{option_id}`: #{label}\n" <> if(custom, do: "Replacement response: #{custom}\n", else: "")
  end

  defp response_text(_decision, %DecisionAnswer{custom_response: response}) do
    "Replacement response: #{response}\n"
  end

  defp bounded_join(header, content, footer) do
    available = max(@max_message_chars - String.length(header) - String.length(footer), 0)
    header <> String.slice(content, 0, available) <> footer
  end

  defp target_issue(%{ticket: %{identifier: identifier} = ticket})
       when is_binary(identifier) and identifier != "" do
    {:ok,
     %Issue{
       id: identifier,
       identifier: identifier,
       title: Map.get(ticket, :title),
       url: Map.get(ticket, :url)
     }}
  end

  defp target_issue(_decision), do: {:error, :target_identity_missing}

  defp target_identifier(%Issue{identifier: identifier}) when is_binary(identifier) and identifier != "",
    do: {:ok, identifier}

  defp target_identifier(%Issue{id: id}) when is_binary(id) and id != "", do: {:ok, id}
  defp target_identifier(%Issue{}), do: {:error, :target_identity_missing}

  defp classify_revalidation({:ok, %Issue{} = issue}, _terminal_states), do: {:ok, issue}
  defp classify_revalidation({:skip, :missing}, _terminal_states), do: {:no_longer_applicable, :missing}

  defp classify_revalidation({:skip, %Issue{} = issue}, terminal_states) do
    if DeliveryTarget.impl().terminal_issue_state?(issue.state, terminal_states) do
      {:no_longer_applicable, {:terminal, issue.state}}
    else
      {:ok, issue}
    end
  end

  # An unbound target is not a tracker fault: the transient
  # `target_revalidation_failed` would retry a missing binding.
  defp classify_revalidation({:error, :delivery_target_unbound} = error, _terminal_states), do: error

  defp classify_revalidation({:error, reason}, _terminal_states) do
    {:error, {:target_revalidation_failed, reason}}
  end

  defp classify_revalidation(other, _terminal_states) do
    {:error, {:target_revalidation_failed, {:invalid_result, other}}}
  end

  defp issue_fetcher(opts) do
    case Keyword.get(opts, :issue_fetcher, &Tracker.fetch_issue_states_by_ids/1) do
      fetcher when is_function(fetcher, 1) -> {:ok, fetcher}
      _other -> {:error, {:target_revalidation_context, :invalid_issue_fetcher}}
    end
  end

  defp attention_opener(opts) do
    case Keyword.get(opts, :attention_opener, &DecisionAttention.open_persisted/6) do
      opener when is_function(opener, 6) -> {:ok, opener}
      _other -> {:error, {:follow_up_projection_context, :invalid_attention_opener}}
    end
  end

  defp attention_resolver(opts) do
    case Keyword.get(opts, :attention_resolver, &DecisionAttention.resolve/3) do
      resolver when is_function(resolver, 3) -> {:ok, resolver}
      _other -> {:error, {:follow_up_projection_context, :invalid_attention_resolver}}
    end
  end

  defp terminal_states(opts) do
    states = Keyword.get_lazy(opts, :terminal_states, fn -> DeliveryTarget.impl().terminal_state_set() end)

    if is_struct(states, MapSet) do
      {:ok, states}
    else
      {:error, {:target_revalidation_context, :invalid_terminal_states}}
    end
  end

  defp revalidate_fun(opts) do
    case Keyword.get(opts, :revalidate_fun, &revalidate_through_target/3) do
      fun when is_function(fun, 3) -> {:ok, fun}
      _other -> {:error, {:target_revalidation_context, :invalid_revalidator}}
    end
  end

  defp send_through_target(server, ticket_identifier, payload),
    do: DeliveryTarget.impl().send_correlated(server, ticket_identifier, payload)

  defp revalidate_through_target(issue, issue_fetcher, terminal_states),
    do: DeliveryTarget.impl().revalidate_issue(issue, issue_fetcher, terminal_states)
end
