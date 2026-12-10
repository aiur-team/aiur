defmodule Aiur.ExecutorBindings do
  @moduledoc false

  alias Aiur.Events
  alias Aiur.ExecutorEvents

  @defaults [
    {"executor.#", "commands:auto"},
    {"system.newsletter.ready", "newsletter:auto"},
    {"system.feature_supply_low", "dispatch:auto"},
    {"system.feature_supply_low.resolved", "dispatch:auto"},
    {"system.dispatch.unlabelled_supply", "dispatch:auto"},
    {"system.dispatch.unlabelled_supply.resolved", "dispatch:auto"},
    {"system.ticket_ledger.orphaned_prefix.*", "attention:auto"},
    {"system.ticket_ledger.orphaned_prefix.*.resolved", "attention:auto"},
    {"system.decision_store.corrupted", "attention:auto"},
    {"system.decision_store.corrupted.resolved", "attention:auto"},
    {"system.dispatch.capacity_starved", "dispatch:auto"},
    {"system.dispatch.capacity_starved.resolved", "dispatch:auto"},
    {"system.fleet.capacity.starved", "dispatch:auto"},
    {"system.fleet.capacity.starved.resolved", "dispatch:auto"},
    {"system.dispatch.prewarm_blocked", "dispatch:auto"},
    {"system.dispatch.prewarm_blocked.resolved", "dispatch:auto"},
    {"system.dispatch.todo_capacity_exceeded", "dispatch:auto"},
    {"system.tracker.auth_preflight_failed", "dispatch:auto"},
    {"system.tracker.auth_preflight_failed.resolved", "dispatch:auto"},
    {"system.tracker.state_labels_missing", "dispatch:auto"},
    {"system.tracker.state_labels_missing.resolved", "dispatch:auto"},
    {"system.tracker.state_label_preflight_failed", "dispatch:auto"},
    {"system.tracker.state_label_preflight_failed.resolved", "dispatch:auto"},
    {"system.toolchain.erlang_missing", "dispatch:auto"},
    {"system.toolchain.erlang_missing.resolved", "dispatch:auto"},
    {"system.toolchain.below_minimum", "dispatch:auto"},
    {"system.toolchain.below_minimum.resolved", "dispatch:auto"},
    {"system.fleet.contradictory_state_labels", "dispatch:auto"},
    {"system.fleet.contradictory_state_labels.resolved", "dispatch:auto"},
    {"system.github.connectivity_lost", "dispatch:auto"},
    {"system.experiment.*.preregister", "experiments:auto"},
    {"system.experiment.*.report_due", "experiments:auto"},
    {"system.experiment.*.cancelled", "experiments:auto"},
    {"ticket.*.agent.attention.*", "attention:auto"},
    {"ticket.*.workspace.hook_slow", "attention:auto"},
    {"ticket.*.queue.attention.#", "attention:auto"},
    {"system.queue.attention.#", "dispatch:auto"},
    {"ticket.*.agent.paused", "attention:auto"},
    {"ticket.*.agent.error.tokens_exhausted", "attention:auto"},
    {"ticket.*.agent.retry_exhausted", "attention:auto"},
    {"ticket.*.stalled", "attention:auto"},
    {"ticket.*.stalled.resolved", "attention:auto"},
    {"ticket.*.agent.handoff.human_review", "handoff:auto"},
    {"ticket.*.pr.parked_ready", "attention:auto"},
    # A mandatory-skill gate refused the ticket start; only the operator can unblock it.
    {"ticket.*.skills.blocked", "attention:auto"},
    {"system.main.ci.failed", "ci:auto"},
    {"system.main.ci.failed.resolved", "ci:auto"},
    {"system.main.ci.flake_rerun", "ci:auto"},
    {"system.main.ci.canary", "attention:auto"},
    {"system.main.ci.unavailable", "attention:auto"},
    {"system.github.actions_write_unavailable", "attention:auto"},
    {"system.github.actions_write_unavailable.resolved", "attention:auto"},
    {"system.release.failed", "attention:auto"},
    {"system.release.failed.resolved", "attention:auto"},
    {"system.main.fixer.*", "attention:auto"},
    {"system.agent.synthetic_load_cap", "attention:auto"},
    # Allowed-contributor intake (#2957): identifier-only, author id attached.
    {"ticket.*.issue.opened.allowed_contributor", "intake:auto"}
  ]

  # Preserve explicit event subscriptions while keeping routine traffic out of the inbox.
  @routine_topics ~w(
    system.executor.wakes_stalled system.executor.wakes_stalled.resolved system.fleet.capacity.backoff
    system.fleet.capacity.resumed system.pr.merged ticket.*.pr.opened
    ticket.*.branch.push ticket.*.pr.merged system.main.ci.flaked
    ticket.*.ci.passed ticket.*.ci.failed ticket.*.pr.ready_for_review
  )

  @spec defaults() :: [{String.t(), String.t()}]
  def defaults, do: @defaults

  @spec patterns() :: [String.t()]
  def patterns, do: Enum.map(@defaults, &elem(&1, 0))

  @spec attention_topic?(String.t()) :: boolean()
  def attention_topic?(topic) do
    Enum.any?(@defaults, fn {pattern, class} ->
      class == "attention:auto" and String.starts_with?(pattern, "ticket.") and
        Events.matches?(pattern, topic)
    end)
  end

  @doc false
  @spec judgment_wake?(String.t(), term()) :: boolean()
  def judgment_wake?(topic, needs_attention) do
    needs_attention != false and not String.ends_with?(topic, ".resolved") and
      not Enum.any?(@routine_topics, &Events.matches?(&1, topic))
  end

  @spec allowlisted?(String.t()) :: boolean()
  def allowlisted?(pattern) when is_binary(pattern) do
    String.starts_with?(pattern, "executor.") or
      Enum.any?(patterns() ++ @routine_topics, &narrowing_of?(pattern, &1)) or
      ticket_narrowing?(pattern)
  end

  defp ticket_narrowing?("ticket." <> rest) do
    case String.split(rest, ".", parts: 2) do
      [ticket, suffix] ->
        ticket != "*" and ticket != "#" and Regex.match?(~r/\A[0-9]+\z/, ticket) and suffix == "#"

      _ ->
        false
    end
  end

  defp ticket_narrowing?(_pattern), do: false

  # Requested bindings may use wildcards where every possible match remains
  # inside a reviewed binding. In particular, a concrete ticket prefix can
  # safely narrow one of the ticket-wide reviewed patterns.
  defp narrowing_of?(requested, reviewed) do
    requested_segments = String.split(requested, ".")
    reviewed_segments = String.split(reviewed, ".")
    pattern_subset?(requested_segments, reviewed_segments)
  end

  defp pattern_subset?([], []), do: true
  defp pattern_subset?(_, ["#" | _]), do: true
  defp pattern_subset?(["#" | _], _), do: false
  defp pattern_subset?([], reviewed), do: Enum.all?(reviewed, &(&1 == "#"))
  defp pattern_subset?(_, []), do: false
  defp pattern_subset?(["*" | rest], ["*" | reviewed]), do: pattern_subset?(rest, reviewed)
  defp pattern_subset?(["*" | _], [literal | _]) when literal not in ["*", "#"], do: false

  defp pattern_subset?([literal | rest], ["*" | reviewed]) when literal not in ["*", "#"],
    do: pattern_subset?(rest, reviewed)

  defp pattern_subset?([literal | rest], [literal | reviewed]) when literal not in ["*", "#"],
    do: pattern_subset?(rest, reviewed)

  defp pattern_subset?(_, _), do: false

  @spec reconcile() :: :ok | {:error, term()}
  def reconcile, do: ExecutorEvents.reconcile_subscriptions(@defaults)
end
