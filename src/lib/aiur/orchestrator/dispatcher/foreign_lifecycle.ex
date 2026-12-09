defmodule Aiur.Orchestrator.Dispatcher.ForeignLifecycle do
  @moduledoc """
  Refuses to start a ticket that carries another lane's active lifecycle label (#8831).

  A ticket labelled `pc:todo` and `agent:todo` cannot be written to: every state write fails
  with `foreign_lifecycle_state`, so each dispatch ends in a refused handoff. The ticket is
  declined instead, with one attention naming both label sets.
  """

  alias Aiur.AgentRunner.LastHandoffError
  alias Aiur.GitHub.{Config, StateLabels}
  alias Aiur.{Issue, Signal}

  @spec foreign?(Issue.t()) :: boolean()
  def foreign?(%Issue{labels: labels} = issue) when is_list(labels) do
    prefix = Config.label_prefix()

    if StateLabels.foreign_candidate_state_label?(labels, prefix, MapSet.new()) do
      announce(issue, prefix)
      true
    else
      false
    end
  end

  def foreign?(_issue), do: false

  defp announce(%Issue{identifier: identifier, labels: labels}, prefix) when is_binary(identifier) do
    {own, foreign} = Enum.split_with(labels, &String.starts_with?(String.downcase(&1), String.downcase(prefix) <> ":"))
    own = Enum.sort(own)
    foreign = foreign |> Enum.filter(&foreign_state_label?/1) |> Enum.sort()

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

  defp announce(_issue, _prefix), do: :ok

  defp foreign_state_label?(label) do
    case label |> String.downcase() |> String.split(":", parts: 2) do
      [_prefix, state] -> state in StateLabels.known_states()
      _other -> false
    end
  end
end
