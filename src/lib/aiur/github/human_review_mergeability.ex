defmodule Aiur.GitHub.HumanReviewMergeability do
  @moduledoc false

  alias Aiur.Config
  alias Aiur.GitHub.Access

  @spec verify_handoff(integer(), String.t(), keyword()) :: :ok | {:error, term()}
  def verify_handoff(pr_number, head, opts) do
    query = """
    query AiurHumanReviewHandoffMergeability($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) {
        pullRequest(number: $number) { headRefOid mergeable }
      }
    }
    """

    request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)

    with {:ok, token} <- Access.require_token(opts),
         {:ok, {owner, name}} <- Access.parse_repo(),
         {:ok, body} <-
           Access.github_graphql(request_fun, token, query, %{"owner" => owner, "name" => name, "number" => pr_number}, caller: "human_review_handoff_mergeability"),
         %{"data" => %{"repository" => %{"pullRequest" => %{"headRefOid" => ^head, "mergeable" => status}}}} <- body do
      case status do
        "CONFLICTING" ->
          {:error, {:stale_review_base, %{pr_number: pr_number, base_branch: Config.base_branch(opts), head_sha: head}}}

        status when status in ["MERGEABLE", "UNKNOWN"] ->
          :ok

        _ ->
          {:error, :review_base_ancestry_unavailable}
      end
    else
      {:error, _reason} = error -> error
      _invalid -> {:error, :review_base_ancestry_unavailable}
    end
  end
end
