defmodule Aiur.GitHub.PullRequests.MergeClosingEvidence do
  @moduledoc false

  alias Aiur.GitHub.Access

  @query """
  query MergeClosingEvidence($owner: String!, $repo: String!, $number: Int!) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        merged
        body
        closingIssuesReferences(first: 100) {
          nodes { number repository { nameWithOwner } }
        }
      }
    }
  }
  """

  @spec fetch(String.t(), pos_integer(), keyword()) :: {:ok, String.t() | nil, [String.t()]} | {:error, term()}
  def fetch(repository, number, opts) do
    request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)

    with [owner, repo] <- String.split(repository, "/", parts: 2),
         {:ok, token} <- Access.require_token(opts),
         {:ok, response} <- Access.github_graphql(request, token, @query, %{owner: owner, repo: repo, number: number}, caller: :merge_closing_evidence),
         %{"merged" => true, "body" => body} = pr <- get_in(response, ["data", "repository", "pullRequest"]) do
      refs = get_in(pr, ["closingIssuesReferences", "nodes"])
      {:ok, body, local_references(refs, repository)}
    else
      {:error, _reason} = error -> error
      _unavailable -> {:error, :merge_closing_evidence_unavailable}
    end
  end

  defp local_references(nodes, repository) do
    for %{"number" => number, "repository" => %{"nameWithOwner" => name}} <- List.wrap(nodes),
        is_integer(number) and number > 0 and is_binary(name) and String.downcase(name) == String.downcase(repository),
        do: to_string(number)
  end
end
