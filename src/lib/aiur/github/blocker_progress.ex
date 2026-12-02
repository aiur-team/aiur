defmodule Aiur.GitHub.BlockerProgress do
  @moduledoc false
  alias Aiur.GitHub.{Access, BoundedBlockedBy, HumanReviewGate, OpenIssueSnapshot}

  @spec approval(String.t(), map() | nil, keyword()) :: {:ok, map() | nil} | {:error, term()}
  def approval(id, row, opts \\ [])
  def approval(_id, %{closed_unmerged?: true}, _opts), do: {:ok, nil}

  def approval(_id, %{pr_number: number} = row, opts) when is_integer(number) do
    with {:ok, approved?} <- HumanReviewGate.approved_pull_request?(number, opts) do
      {:ok, %{pr_number: number, head_sha: row.head_sha, stage: if(approved?, do: :pr_approved, else: :pr_opened), source: :review}}
    end
  end

  def approval(id, _row, opts) do
    case identity(id) do
      nil -> {:ok, nil}
      row -> approval(id, row, opts)
    end
  end

  @spec identity(String.t()) :: map() | nil
  def identity(id) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, %{data: %{"number" => number, "state" => state, "draft" => false} = pr}} <- Access.fetch_resource(Access.key(:branch_pull_request, owner, repo, id)),
         true <- is_integer(number) and number > 0 and state in ["open", "closed"],
         true <- same_repo?(pr, "#{owner}/#{repo}") do
      %{
        pr_number: number,
        head_sha: get_in(pr, ["head", "sha"]),
        stage: if(pr["merged"] == true, do: :pr_merged, else: :pr_opened),
        merged_at: pr["merged_at"],
        closed_unmerged?: pr["state"] == "closed" and pr["merged"] != true,
        source: :boot_identity
      }
    else
      _ -> nil
    end
  end

  @spec confirmed_resolved?(String.t(), integer(), map() | nil) :: boolean()
  def confirmed_resolved?(id, confirmed_at, progress) do
    case Access.parse_repo() do
      {:ok, {owner, repo}} -> merged?(id, owner <> "/" <> repo, confirmed_at, progress) or closed?(id, owner, repo, confirmed_at)
      _unknown_repo -> false
    end
  end

  defp merged?(id, repo, confirmed_at, row) do
    (String.downcase(row[:repo] || "") == String.downcase(repo) and merged_since?(row, confirmed_at)) or
      merged_since?(identity(id), confirmed_at)
  end

  defp merged_since?(%{stage: :pr_merged}, 0), do: true

  defp merged_since?(%{stage: :pr_merged, merged_at: at}, confirmed_at) when is_binary(at) do
    # GitHub merge times have second resolution.
    case DateTime.from_iso8601(at) do
      {:ok, merged_at, _offset} -> DateTime.to_unix(merged_at) >= div(confirmed_at, 1000)
      _invalid -> false
    end
  end

  defp merged_since?(_row, _confirmed_at), do: false

  defp closed?(id, owner, repo, confirmed_at) do
    record = Access.fetch_resource(Access.key(:issue, owner, repo, id))
    listing = OpenIssueSnapshot.fetch_labels(owner, repo, BoundedBlockedBy.max_age_ms())
    closed_in_latest?(record, listing, id, confirmed_at)
  end

  defp closed_in_latest?(record, {:ok, issues, listed_from}, id, confirmed_at) do
    case record do
      {:ok, %{data: %{"state" => state}, full_body_at_ms: at}} when is_integer(at) and at >= listed_from -> state == "closed"
      _older_or_missing -> listed_from >= confirmed_at and not Map.has_key?(issues, id)
    end
  end

  defp closed_in_latest?({:ok, %{data: %{"state" => "closed"}}}, _listing, _id, _confirmed_at), do: true
  defp closed_in_latest?(_record, _listing, _id, _confirmed_at), do: false

  defp same_repo?(pr, repo) do
    case get_in(pr, ["head", "repo", "full_name"]) do
      head_repo when is_binary(head_repo) -> String.downcase(head_repo) == String.downcase(repo)
      _ -> false
    end
  end
end
