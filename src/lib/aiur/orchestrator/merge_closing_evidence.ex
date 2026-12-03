defmodule Aiur.Orchestrator.MergeClosingEvidence do
  @moduledoc false

  alias Aiur.GitHub.Client
  alias Aiur.RecentMerge

  @spec integration_merge?(String.t() | nil) :: boolean()
  def integration_merge?(nil), do: true
  def integration_merge?(ref), do: ref == Aiur.Config.base_branch()

  @spec closes?(RecentMerge.t(), String.t()) :: boolean()
  def closes?(%RecentMerge{ticket_id: id} = merge, id) do
    id in merge.closing_issue_ids or id in RecentMerge.closing_issue_identifiers_in_body(merge.summary, merge.repository)
  end

  def closes?(merge, id), do: id in RecentMerge.closing_issue_identifiers(merge)

  @spec lookup_needed?(String.t(), String.t() | nil, String.t() | nil) :: boolean()
  def lookup_needed?(id, body, repository) do
    id not in RecentMerge.closing_issue_identifiers_in_body(body, repository) and
      id not in RecentMerge.referenced_issue_identifiers_in_body(body, repository)
  end

  @spec fetch(String.t() | nil, term(), keyword()) :: {:ok, String.t() | nil, [String.t()]} | {:error, term()}
  def fetch(repo, number, opts) when is_binary(repo) and is_integer(number) and number > 0 do
    read = Keyword.get(opts, :fetch_merge_closing_evidence_fun, &Client.fetch_merge_closing_evidence/3)
    read.(repo, number, opts)
  end

  def fetch(_repo, _number, _opts), do: {:error, :merge_identity_unavailable}
end
