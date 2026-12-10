defmodule Aiur.GitHub.HumanReviewGate.PublicationStatus do
  @moduledoc false

  alias Aiur.GitHub.Access

  @spec read(pos_integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def read(pr_number, opts) do
    query =
      "query AiurPublicationStatus($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { headRefOid mergeable reviewDecision } } }"

    with {:ok, token} <- Access.require_token(opts),
         {:ok, {owner, name}} <- Access.parse_repo(),
         {:ok, %{"data" => %{"repository" => %{"pullRequest" => pr}}}} <-
           Access.github_graphql(
             Keyword.get(opts, :request_fun, &Access.default_request_fun/1),
             token,
             query,
             %{"owner" => owner, "name" => name, "number" => pr_number},
             caller: Keyword.get(opts, :caller, "publication_agent_pr_status")
           ),
         %{"headRefOid" => head, "mergeable" => mergeable, "reviewDecision" => decision} <- pr,
         true <-
           is_binary(head) and mergeable in ["MERGEABLE", "CONFLICTING", "UNKNOWN"] and
             decision in [nil, "APPROVED", "CHANGES_REQUESTED", "REVIEW_REQUIRED"] do
      {:ok, %{head_sha: head, mergeable: mergeable, review_decision: decision}}
    else
      {:error, _reason} = error -> error
      _invalid -> {:error, :invalid_pull_request_status}
    end
  end
end
