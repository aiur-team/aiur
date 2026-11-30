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
  @design_line ~r/^Design:[ \t]*\S/m

  @spec held?(Issue.t()) :: boolean()
  def held?(%Issue{state: state, labels: labels, description: body}) do
    names = Enum.map(labels || [], &String.downcase/1)

    IssueStates.normalize_issue_state(state) == "todo" and Enum.any?(@ui_labels, &(&1 in names)) and
      not (@approved_label in names and is_binary(body) and Regex.match?(@design_line, body))
  end
end
