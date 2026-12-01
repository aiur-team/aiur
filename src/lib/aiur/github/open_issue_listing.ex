defmodule Aiur.GitHub.OpenIssueListing do
  @moduledoc "Records and publishes complete open listings with their pre-request observation time."
  alias Aiur.AllowedContributors
  alias Aiur.GitHub.OpenIssueSnapshot

  @spec subscribe(String.t()) :: :ok | {:error, term()}
  def subscribe(repository), do: Phoenix.PubSub.subscribe(Aiur.PubSub, topic(repository))

  @spec record(String.t(), String.t(), [Aiur.Issue.t()], DateTime.t()) :: :ok
  def record(owner, repo, issues, listed_from) do
    labels = Map.new(issues, &{&1.id, label_snapshot(&1)})
    issue_rows = Enum.map(issues, &Map.take(%{&1 | description: String.slice(&1.description || "", 0, 4_000)}, [:id, :identifier, :title, :description, :labels, :build_order_role, :sub_issues]))
    OpenIssueSnapshot.put(owner, repo, Enum.map(issues, & &1.id), labels, listed_from, issue_rows)
    AllowedContributors.offer_open_issues(issues)
    repository = String.downcase(owner <> "/" <> repo)

    if Process.whereis(Aiur.PubSub) do
      Phoenix.PubSub.broadcast(Aiur.PubSub, topic(repository), {:open_issue_listing, repository, issues, listed_from})
    end

    :ok
  end

  defp label_snapshot(issue) do
    base = %{labels: issue.labels, updated_at: issue.updated_at}
    if map_size(issue.label_descriptions || %{}) > 0, do: Map.put(base, :label_descriptions, issue.label_descriptions), else: base
  end

  defp topic(repository), do: "github:open_issue_listing:" <> String.downcase(repository)
end
