defmodule Aiur.Orchestrator.Dispatcher.ForeignLifecycle do
  @moduledoc """
  Refuses to start a ticket that carries another lane's active lifecycle label (#8831).

  A ticket labelled `pc:todo` and `agent:todo` cannot be written to: every state write fails
  with `foreign_lifecycle_state`, so each dispatch ends in a refused handoff. The ticket is
  declined instead, with one attention naming both label sets.
  """

  alias Aiur.AgentRunner.LastHandoffError
  alias Aiur.GitHub.{Config, ForeignLabels}
  alias Aiur.{Instance, Issue, Signal}

  @spec foreign?(Issue.t()) :: boolean()
  def foreign?(%Issue{labels: labels} = issue) when is_list(labels) do
    # Under `instance.ownership: github` the ownership lease decides at admission (#8625).
    if Instance.durable_ownership?(), do: false, else: foreign_labels?(issue, labels)
  end

  def foreign?(_issue), do: false

  defp foreign_labels?(issue, labels) do
    prefix = Config.label_prefix()

    case ForeignLabels.lifecycle(labels, prefix) do
      [] ->
        false

      foreign ->
        announce(issue, prefix, foreign)
        true
    end
  end

  defp announce(%Issue{identifier: identifier, labels: labels}, prefix, foreign) when is_binary(identifier) do
    own = labels |> Enum.filter(&String.starts_with?(String.downcase(&1), String.downcase(prefix) <> ":")) |> Enum.sort()
    foreign = Enum.sort(foreign)

    if LastHandoffError.first?({:foreign_lifecycle, identifier, own, foreign}) do
      Signal.agent_alert(
        "ticket.#{identifier}.agent.attention.foreign_lifecycle_state",
        "Ticket #{identifier} is not dispatched: it carries another lane's lifecycle label. #{prefix}: labels #{inspect(own)}; other labels #{inspect(foreign)}. Remove the one that does not belong.",
        issue: identifier,
        needs_attention: true,
        central: true
      )
    end

    :ok
  end

  defp announce(_issue, _prefix, _foreign), do: :ok
end
