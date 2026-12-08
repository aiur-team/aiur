defmodule Aiur.GitHub.ReferencingPullRequests do
  @moduledoc "Lists every same-repository pull request that references an issue, in any state."

  alias Aiur.GitHub.{Access, Comments}

  @spec list(String.t(), keyword()) :: {:ok, [%{number: pos_integer(), state: :open | :closed | :merged}]} | {:error, term()}
  def list(issue_number, opts \\ []) when is_binary(issue_number) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token() do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues/#{issue_number}/timeline?per_page=100"

      with {:ok, events} <- Comments.fetch_repo_comment_stream(request_fun, token, url, [], caller: "issue_referencing_pulls") do
        full_name = String.downcase("#{owner}/#{repo}")
        {:ok, events |> Enum.flat_map(&pull(&1, full_name)) |> Enum.uniq_by(& &1.number)}
      end
    end
  end

  defp pull(%{"event" => "cross-referenced", "source" => %{"issue" => %{"number" => number, "pull_request" => %{} = pull} = issue}}, full_name) do
    if String.downcase(get_in(issue, ["repository", "full_name"]) || "") == full_name,
      do: [%{number: number, state: state(issue["state"], pull["merged_at"])}],
      else: []
  end

  defp pull(_event, _full_name), do: []

  defp state(_state, merged_at) when is_binary(merged_at), do: :merged
  defp state("open", _merged_at), do: :open
  defp state(_state, _merged_at), do: :closed
end
