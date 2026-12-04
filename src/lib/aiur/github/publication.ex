defmodule Aiur.GitHub.Publication do
  @moduledoc "Imports a ticket's commit or patch into daemon-owned staging, pushes its ticket branch, opens a draft PR, and marks that PR ready through the daemon."

  alias Aiur.GitHub.Access
  alias Aiur.GitHub.Publication.Body
  alias Aiur.GitHub.Publication.Comment
  alias Aiur.GitHub.Publication.Identity
  alias Aiur.GitHub.Publication.Staging
  alias Aiur.GitHub.Publication.Status
  alias Aiur.GitHub.PullRequests
  alias Aiur.RepoBase

  @sha ~r/\A[0-9a-f]{40}\z/i

  @spec publish(map(), Path.t() | nil, String.t() | nil, map(), keyword()) ::
          {:ok, map()} | {:error, term()}
  def publish(issue, workspace, _worker_host, request, opts \\ []) do
    with {:ok, identifier} <- Identity.github_issue_number(issue),
         :ok <- Identity.ownership_fence(identifier, opts),
         {:ok, repo} <- Identity.configured_repo(opts),
         {:ok, token} <- Identity.daemon_token(opts),
         {:ok, branch} <- Identity.ticket_branch(request, identifier),
         {:ok, base} <- Identity.authorized_base(issue, request, repo, opts),
         :ok <- Body.validate_before_push(Body.close_issue(request["body"], identifier), base),
         {:ok, staging} <- make_staging(repo, opts),
         {:ok, head_sha} <-
           Staging.stage_and_push(staging, workspace, request, branch, base, repo, token, opts),
         {:ok, body} <- Body.finalize(Body.close_issue(request["body"], identifier), head_sha, base),
         create_fun <- Keyword.get(opts, :create_fun, &PullRequests.Create.create/6),
         {:ok, pr} <-
           create_fun.(head_sha, branch, base.branch, request["title"], body,
             token: token,
             request_fun: pinned_request_fun(opts)
           ) do
      {:ok,
       %{
         pull_request: pr["html_url"],
         number: pr["number"],
         head_sha: head_sha,
         branch: branch,
         base: base.branch
       }}
    end
  end

  @spec mark_ready(map(), Path.t() | nil, String.t() | nil, map(), keyword()) ::
          {:ok, map()} | {:error, term()}
  def mark_ready(issue, _workspace, _worker_host, request, opts \\ []) do
    with {:ok, identifier} <- Identity.github_issue_number(issue),
         :ok <- Identity.ownership_fence(identifier, opts),
         {:ok, repo} <- Identity.configured_repo(opts),
         {:ok, token} <- Identity.daemon_token(opts),
         {:ok, branch} <- Identity.ticket_branch(request, identifier),
         {:ok, base} <- Identity.authorized_base(issue, request, repo, opts),
         head when is_binary(head) <- request["head_sha"],
         true <- Regex.match?(@sha, head),
         number when is_integer(number) and number > 0 <- request["pull_request_number"],
         {:ok, body} <- Body.ready(request["body"], head, repo.slug),
         ready_fun <- Keyword.get(opts, :ready_fun, &PullRequests.Ready.mark_ready/7),
         {:ok, pr} <-
           ready_fun.(number, branch, base.branch, base.sha, head, body,
             token: token,
             request_fun: pinned_request_fun(opts)
           ) do
      {:ok,
       %{
         pull_request: pr["html_url"],
         number: pr["number"],
         head: head,
         branch: branch,
         base: base.branch,
         ready: true
       }}
    else
      {:error, reason} -> {:error, reason}
      false -> {:error, :invalid_head_sha}
      _missing -> {:error, :invalid_ready_request}
    end
  end

  @spec submit_review(map(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def submit_review(issue, request, opts \\ []) do
    with {:ok, identifier} <- Identity.github_issue_number(issue),
         :ok <- Identity.ownership_fence(identifier, opts),
         {:ok, repo} <- Identity.configured_repo(opts),
         {:ok, token} <- Identity.daemon_token(opts),
         {:ok, branch} <- Identity.ticket_branch(request, identifier),
         {:ok, base} <- Identity.authorized_base(issue, request, repo, opts),
         head when is_binary(head) <- request["head_sha"],
         true <- Regex.match?(@sha, head),
         number when is_integer(number) and number > 0 <- request["pull_request_number"],
         body when is_binary(body) <- request["review_body"],
         true <- String.starts_with?(body, "Agent review at #{head}") or String.starts_with?(body, "Aiur self-review at #{head}:"),
         pr_body when is_binary(pr_body) <- request["body"],
         :ok <- Body.validate_review(repo.slug, pr_body, head, request["base_sha"]),
         review_fun <- Keyword.get(opts, :review_fun, &PullRequests.Review.submit/7),
         {:ok, review} <- review_fun.(number, branch, base.branch, head, body, pr_body, token: token, request_fun: pinned_request_fun(opts)) do
      {:ok, %{pull_request_number: number, head_sha: head, review: review["html_url"], repo: repo.slug}}
    else
      {:error, reason} -> {:error, reason}
      false -> {:error, :invalid_agent_review}
      _missing -> {:error, :invalid_agent_review_request}
    end
  end

  @spec write_comment(map(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def write_comment(issue, request, opts \\ []) do
    with {:ok, identifier} <- Identity.github_issue_number(issue),
         :ok <- Identity.ownership_fence(identifier, opts),
         body when is_binary(body) <- request["body"],
         {:ok, token} <- Identity.daemon_token(opts),
         {:ok, comment} <-
           Comment.write(identifier, body, request["comment_id"],
             token: token,
             request_fun: pinned_request_fun(opts)
           ) do
      {:ok, comment}
    else
      {:error, reason} -> {:error, reason}
      _missing -> {:error, :invalid_issue_comment}
    end
  end

  @spec pull_request_status(map(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def pull_request_status(issue, request, opts \\ []) do
    Status.read(issue, request, Keyword.put(opts, :request_fun, pinned_request_fun(opts)))
  end

  # Pinning keeps the machine-user PAT: an unpinned request lets the credential
  # pool re-sign it with the App installation token, a ruleset bypass actor.
  defp pinned_request_fun(opts) do
    request_fun = Keyword.get(opts, :request_fun) || (&Access.default_request_fun/1)
    &request_fun.(Map.put(&1, :credential_pinned?, true))
  end

  defp make_staging(repo, opts) do
    root =
      Keyword.get(
        opts,
        :staging_root,
        Path.join(RepoBase.repo_path(repo.url), "publication-staging")
      )

    with :ok <- File.mkdir_p(root),
         {:ok, %File.Stat{type: :directory}} <- File.lstat(root),
         :ok <- File.chmod(root, 0o700) do
      path = Path.join(root, "publish-#{System.unique_integer([:positive])}")
      File.mkdir_p!(path)
      File.chmod!(path, 0o700)
      {:ok, path}
    else
      _ -> {:error, :private_staging_unavailable}
    end
  rescue
    _ -> {:error, :private_staging_unavailable}
  end
end
