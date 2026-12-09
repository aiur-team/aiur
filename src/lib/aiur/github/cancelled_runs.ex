defmodule Aiur.GitHub.CancelledRuns do
  @moduledoc "Counts cancelled workflow runs on a branch, for the convergence guard's CI-cancel trigger (#8830)."

  alias Aiur.GitHub.Access

  # Commits GitHub makes itself (the update-branch merge) carry this committer email.
  @web_flow_email "noreply@github.com"

  @doc """
  Counts runs the worker's own pushes cancelled (#8843 item 2). A cancelled run
  counts only when the next run of the same workflow was created no later than
  the cancellation (a concurrency supersede, not a manual cancel) and that next
  run is on a commit the worker pushed (not a GitHub-made update-branch merge,
  which runs under the same login). `:since` (DateTime) drops older runs.
  """
  @spec count(String.t(), keyword()) :: non_neg_integer()
  def count(branch, opts \\ []) when is_binary(branch) do
    since = Keyword.get(opts, :since)

    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1),
         url =
           "#{Access.base_url()}/repos/#{owner}/#{repo}/actions/runs?branch=#{URI.encode_www_form(branch)}" <>
             "#{created_filter(since)}&per_page=100",
         {:ok, %{status: 200, body: %{"workflow_runs" => runs}}} when is_list(runs) <-
           request_fun.(%{method: :get, url: url, token: token}) do
      runs
      |> Enum.filter(&created_since?(&1, since))
      |> Enum.group_by(&Map.get(&1, "workflow_id"))
      |> Enum.map(fn {_workflow, group} -> group |> Enum.sort_by(&at(&1, "created_at"), DateTime) |> superseded_by_worker() end)
      |> Enum.sum()
    else
      _ -> 0
    end
  end

  defp created_filter(nil), do: ""
  defp created_filter(%DateTime{} = since), do: "&created=" <> URI.encode_www_form(">=" <> DateTime.to_iso8601(since))

  defp superseded_by_worker(sorted) do
    sorted
    |> Enum.chunk_every(2, 1, :discard)
    |> Enum.count(fn [run, next] ->
      Map.get(run, "conclusion") == "cancelled" and supersedes?(next, run) and worker_push?(next)
    end)
  end

  defp supersedes?(next, run) do
    case at(run, "updated_at") do
      %DateTime{} = cancelled -> DateTime.compare(at(next, "created_at"), cancelled) != :gt
      nil -> false
    end
  end

  defp worker_push?(run), do: get_in(run, ["head_commit", "committer", "email"]) not in [nil, @web_flow_email]

  defp created_since?(run, since) do
    case at(run, "created_at") do
      nil -> false
      created -> since == nil or DateTime.compare(created, since) != :lt
    end
  end

  defp at(run, key) do
    with value when is_binary(value) <- Map.get(run, key),
         {:ok, dt, _} <- DateTime.from_iso8601(value) do
      dt
    else
      _ -> nil
    end
  end
end
