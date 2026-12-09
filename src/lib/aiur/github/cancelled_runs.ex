defmodule Aiur.GitHub.CancelledRuns do
  @moduledoc "Counts cancelled workflow runs on a branch, for the convergence guard's CI-cancel trigger (#8830)."

  alias Aiur.GitHub.Access

  @doc """
  Options: `:since` (DateTime, only runs created at or after it) and `:actor`
  (login that triggered the run; Executor update-branch and manual cancels by
  others are not the worker's pushes).
  """
  @spec count(String.t(), keyword()) :: non_neg_integer()
  def count(branch, opts \\ []) when is_binary(branch) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1),
         url = "#{Access.base_url()}/repos/#{owner}/#{repo}/actions/runs?branch=#{URI.encode_www_form(branch)}&status=cancelled&per_page=100",
         {:ok, %{status: 200, body: %{"workflow_runs" => runs}}} when is_list(runs) <-
           request_fun.(%{method: :get, url: url, token: token}) do
      since = Keyword.get(opts, :since)
      actor = Keyword.get(opts, :actor)
      Enum.count(runs, &(created_since?(&1, since) and by_actor?(&1, actor)))
    else
      _ -> 0
    end
  end

  defp created_since?(_run, nil), do: true

  defp created_since?(run, %DateTime{} = since) do
    with created when is_binary(created) <- Map.get(run, "created_at"),
         {:ok, at, _} <- DateTime.from_iso8601(created) do
      DateTime.compare(at, since) != :lt
    else
      _ -> false
    end
  end

  defp by_actor?(_run, nil), do: true

  defp by_actor?(run, actor) do
    login = get_in(run, ["triggering_actor", "login"]) || get_in(run, ["actor", "login"])
    login == actor
  end
end
