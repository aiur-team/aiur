defmodule Aiur.CI.FlakeRepairHandoff do
  @moduledoc false

  alias Aiur.{Config, Issue}
  alias Aiur.LandingWatch.Journal
  alias Aiur.Orchestrator.ReworkGate

  @spec check(Issue.t(), String.t(), keyword()) :: :allow | {:refused, atom(), String.t()}
  def check(issue, target, opts) when target in ["ci-wait", "human-review"] do
    if "flake" in Issue.label_names(issue), do: verify(issue, opts), else: :allow
  end

  def check(_issue, _target, _opts), do: :allow

  defp verify(issue, opts) do
    with {:ok, state} <- Journal.state(opts),
         [_ | _] = tests <- tests_for_issue(state, issue.identifier) do
      verify_tests(issue, state, tests, opts)
    else
      {:ok, _} -> :allow
      {:error, reason} -> {:refused, :flake_repair_evidence_unavailable, "Could not read flake repair evidence: #{inspect(reason)}"}
      [] -> :allow
    end
  end

  defp tests_for_issue(state, identifier) do
    for {test, %{"issue" => number}} <- state["suspected_flakes"] || %{}, to_string(number) == identifier, do: test
  end

  defp verify_tests(issue, state, tests, opts) do
    required = Keyword.get_lazy(opts, :flake_repair_passes, fn -> Config.settings!().agent.flake_repair_passes end)
    verification = get_in(state, ["flake_repairs", issue.identifier]) || %{}

    with {:ok, %{"number" => pr} = pull} <- ReworkGate.open_pr(issue.identifier, opts),
         head when is_binary(head) and head != "" <- ReworkGate.head_sha(pull),
         true <- Enum.all?(tests, &verified?(verification[&1], pr, head, required)) do
      :allow
    else
      _ -> {:refused, :flake_repair_evidence_missing, "Submit #{required} consecutive passing test executions on the repair PR head with aiur ci-report before handing it off."}
    end
  end

  defp verified?(%{"pr" => pr, "head" => head, "count" => count}, pr, head, required), do: count >= required
  defp verified?(_row, _pr, _head, _required), do: false
end
