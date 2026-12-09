defmodule Aiur.Orchestrator.CiLifecycle.PollRetryEvidence do
  @moduledoc false

  alias Aiur.Events.GithubCIPoller
  alias Aiur.Orchestrator.CiLifecycle.CancelledMergeGroup

  @spec observe(term(), map(), keyword()) :: term()
  def observe({_, {:ok, %{results: results}}} = observation, baseline, opts) when is_list(results) do
    for %{decision: :passed, target: target} = result <- results, !result[:delivered] do
      result
      |> CancelledMergeGroup.classify_departure(get_in(baseline, [:poll_cache, target]))
      |> GithubCIPoller.observe_retry_pass(opts)
    end

    observation
  end

  def observe(observation, _baseline, _opts), do: observation
end
