defmodule Aiur.GitHub.CancelledRuns do
  @moduledoc "Counts cancelled workflow runs on a branch, for the convergence guard's CI-cancel trigger (#8830)."

  alias Aiur.GitHub.Access

  @spec count(String.t(), keyword()) :: non_neg_integer()
  def count(branch, opts \\ []) when is_binary(branch) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1),
         url = "#{Access.base_url()}/repos/#{owner}/#{repo}/actions/runs?branch=#{URI.encode_www_form(branch)}&status=cancelled&per_page=100",
         {:ok, %{status: 200, body: %{"workflow_runs" => runs}}} when is_list(runs) <-
           request_fun.(%{method: :get, url: url, token: token}) do
      length(runs)
    else
      _ -> 0
    end
  end
end
