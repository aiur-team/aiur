defmodule Aiur.AgentRunner.MergedHandoff do
  @moduledoc """
  Finds the merged PR that lets a ticket with no open PR still reach human-review (#8831).

  Without it a ticket whose PR already merged was refused as "no PR" and dispatched again
  every few minutes (og#1410, ~60 flips in 6 h).
  """

  alias Aiur.Orchestrator.MergedPullRequestFinder

  @spec find(map(), String.t()) :: {:ok, map() | nil} | {:error, term()}
  def find(coordination, identifier) do
    case Map.get(coordination, :merged_pr_finder) do
      finder when is_function(finder, 1) -> finder.(identifier)
      _ -> MergedPullRequestFinder.find(identifier, branch(Map.get(coordination, :handoff_workspace)), terminal_pr_lookup: true)
    end
  end

  defp branch(workspace) when is_binary(workspace) do
    case System.cmd("git", ["-C", workspace, "branch", "--show-current"], stderr_to_stdout: true) do
      {out, 0} -> if String.trim(out) == "", do: nil, else: String.trim(out)
      _ -> nil
    end
  rescue
    _ -> nil
  end

  defp branch(_workspace), do: nil
end
