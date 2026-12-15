defmodule Aiur.Ownership.View.Refresh do
  @moduledoc "Refreshes the project repository's view through the uncached ownership-ref adapter."

  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Ownership.{ExternalClaims, GitHubRef, ReworkForwarder, View}

  @spec run(String.t() | nil, keyword()) :: :ok
  def run(repo \\ GitHubConfig.repo(), opts \\ [])

  def run(nil, _opts), do: :ok

  def run(repo, opts) do
    list = Keyword.get(opts, :list_owned_fun, &GitHubRef.list_owned/3)
    started_at = Keyword.get_lazy(opts, :started_at, &DateTime.utc_now/0)

    entries =
      case list.(repo, "refs/aiur/owners/", []) do
        {:ok, entries} ->
          entries = ExternalClaims.expire(repo, entries, opts)
          entries = ReworkForwarder.recover(repo, entries, opts)
          ReworkForwarder.run(repo, entries, opts)
          Enum.map(entries, &record/1)

        {:unknown, _reason} ->
          :unknown
      end

    View.replace_all(repo, entries, started_at)
  end

  defp record({ticket, {:ok, %{record: record}}}), do: {ticket, record}
  defp record({ticket, {:unknown, _reason}}), do: {ticket, :unknown}
end
