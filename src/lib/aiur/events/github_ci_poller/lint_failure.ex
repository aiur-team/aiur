defmodule Aiur.Events.GithubCIPoller.LintFailure do
  @moduledoc false

  alias Aiur.CI.FailureDigest
  alias Aiur.Events.GithubCIPoller.StaleBase
  alias Aiur.PrePrEvidence
  require Logger

  @doc false
  @spec recover_lint_failure(map(), map(), keyword()) :: map()
  def recover_lint_failure(_issue, result, opts) do
    if StaleBase.hold_for_watcher?(result, opts) do
      Map.merge(result, %{decision: :pending, pending_reason: :ci_recovery, recovery: "approved_stale_base"})
    else
      with_lint_digest(Map.put(result, :pr_lint_rework?, true), opts)
    end
  end

  defp with_lint_digest(result, opts) do
    build_digest = Keyword.get(opts, :ci_failure_digest, &FailureDigest.build/2)

    case build_digest.(result.head_sha, opts) do
      {:ok, digest} ->
        Map.put(result, :ci_failure_digest, digest)

      {:error, reason} ->
        Logger.warning("PR lint failure details unavailable: head=#{result.head_sha} reason=#{inspect(reason)}")
        result
    end
  end

  @doc false
  @spec pr_lint_failed?(map()) :: boolean()
  def pr_lint_failed?(%{decision: :failed, repository: repo, draft?: false, failures: failures}) do
    PrePrEvidence.required?(repo) and Enum.any?(failures, &match?(%{name: "lint", kind: "check_run", result: "failure"}, &1))
  end

  def pr_lint_failed?(_result), do: false
end
