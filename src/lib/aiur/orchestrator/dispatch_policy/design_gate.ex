defmodule Aiur.Orchestrator.DispatchPolicy.DesignGate do
  @moduledoc """
  Holds a UI ticket from implementation until it links an approved Claude
  Design export (#8325): the issue body carries a `Design:` line and a human
  has applied `design:approved`. Only `todo` is held, so tickets already past
  implementation start are never stranded.
  """

  alias Aiur.Issue
  alias Aiur.Orchestrator.DispatchPolicy.IssueStates

  @ui_labels ["area:ui", "role:ui"]
  @approved_label "design:approved"

  @spec held?(Issue.t()) :: boolean()
  def held?(%Issue{state: state, labels: labels, description: body}) do
    names = Enum.map(labels || [], &String.downcase/1)

    IssueStates.normalize_issue_state(state) == "todo" and Enum.any?(@ui_labels, &(&1 in names)) and
      not (@approved_label in names and is_binary(body) and Enum.any?(String.splitter(body, "\n"), &design_line?/1))
  end

  @doc false
  @spec approved?(Issue.t()) :: boolean()
  def approved?(%Issue{state: state, labels: labels, description: body}) do
    names = Enum.map(labels || [], &String.downcase/1)

    IssueStates.normalize_issue_state(state) == "todo" and Enum.any?(@ui_labels, &(&1 in names)) and
      @approved_label in names and is_binary(body) and Enum.any?(String.splitter(body, "\n"), &design_line?/1)
  end

  defp design_line?("Design:" <> rest), do: design_value?(rest)
  defp design_line?(_line), do: false

  defp design_value?(<<byte, rest::binary>>) when byte in [?\s, ?\t], do: design_value?(rest)
  defp design_value?(<<byte, _::binary>>), do: byte not in [?\r, ?\f, ?\v]
  defp design_value?(<<>>), do: false
end
