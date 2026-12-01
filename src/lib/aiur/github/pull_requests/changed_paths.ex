defmodule Aiur.GitHub.PullRequests.ChangedPaths do
  @moduledoc false

  alias Aiur.GitHub.{Access, ChangedPaths, Comments, ResourceFetch}

  @spec fetch_pull_request_changed_paths(String.t() | integer(), keyword()) ::
          {:ok, [String.t()]} | {:error, term()}
  def fetch_pull_request_changed_paths(pr_number, opts \\ []) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         key <- Access.key_for_repo(:pull_request_files, "#{owner}/#{repo}", pr_number),
         freshness <- Keyword.get(opts, :freshness, :any),
         {:ok, paths, _meta} <-
           ResourceFetch.need(
             key,
             &fetch_changed_paths(&1, owner, repo, pr_number, opts),
             freshness: freshness,
             reason: "merged pull request files"
           ) do
      {:ok, paths}
    end
  end

  defp fetch_changed_paths(_fetch_opts, owner, repo, pr_number, opts) do
    with {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls/#{pr_number}/files?per_page=100"

      case Comments.fetch_repo_comment_stream(request_fun, token, url, [],
             caller: "pull_request_changed_paths"
           ) do
        {:ok, files} -> ChangedPaths.decode(files)
        {:error, _reason} = error -> error
      end
    end
  end
end
