defmodule Aiur.Orchestrator.IssueSync.StaleLabelRepair do
  @moduledoc """
  Repairs impossible label combinations on each poll (#8751).

  `agent:rework` never legitimately coexists with `agent:parked`: a stranded
  park would hold the ticket and its PR indefinitely. The retired
  `agent:body-fix` label (#8618) is dropped from any polled ticket.
  """

  require Logger

  alias Aiur.GitHub.Config
  alias Aiur.Issue
  alias Aiur.Orchestrator.TicketTransition

  @spec repair([Issue.t()], keyword()) :: [Issue.t()]
  def repair(issues, opts \\ []) when is_list(issues) do
    prefix = Keyword.get_lazy(opts, :prefix, &Config.label_prefix/0)
    remove = Keyword.get(opts, :remove_label_fun, &remove_label/2)
    Enum.map(issues, &repair_issue(&1, prefix, remove))
  end

  defp remove_label(identifier, label), do: TicketTransition.write_marker(identifier, :remove, label, writer: :stale_label_repair)

  defp repair_issue(%Issue{labels: labels} = issue, prefix, remove) when is_list(labels) do
    stale = stale_labels(issue, labels, prefix)

    case Enum.filter(stale, &(remove.(issue.identifier, &1) == :ok)) do
      [] ->
        issue

      removed ->
        Logger.warning("Removed stale labels #{inspect(removed)} from #{issue.identifier}")
        %{issue | labels: labels -- removed, parked: issue.parked and "#{prefix}:parked" not in removed}
    end
  end

  defp repair_issue(issue, _prefix, _remove), do: issue

  defp stale_labels(issue, labels, prefix) do
    retired = "#{prefix}:body-fix"
    parked = "#{prefix}:parked"
    rework? = "rework" in (issue.state_labels || []) or issue.state in ["rework", "Rework"]
    Enum.filter(labels, &(&1 == retired or (rework? and &1 == parked)))
  end
end
