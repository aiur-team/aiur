defmodule Aiur.GitHub.Publication.Comment do
  @moduledoc "Creates or updates an issue comment through the daemon GitHub identity."

  alias Aiur.GitHub.{Access, AgentMarker, Config, WriteThrough}
  alias Aiur.Tracker.AgentWorkpad

  @spec write(String.t(), String.t(), integer() | nil, keyword()) ::
          {:ok, map()} | {:error, term()}
  def write(issue_number, body, comment_id, opts)
      when is_binary(issue_number) and is_binary(body) and (is_nil(comment_id) or is_integer(comment_id)) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun) || (&Access.default_request_fun/1)
      expected_issue_url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues/#{issue_number}"
      body = AgentMarker.stamp(body)

      if is_nil(comment_id) do
        find_or_create(request_fun, token, owner, repo, expected_issue_url, body, opts)
      else
        update(request_fun, token, owner, repo, expected_issue_url, comment_id, body, opts)
      end
    end
  end

  def write(_issue_number, _body, _comment_id, _opts), do: {:error, :invalid_issue_comment}

  defp create(request_fun, token, expected_issue_url, body) do
    url = "#{expected_issue_url}/comments"

    case request_fun.(%{
           method: :post,
           url: url,
           token: token,
           caller: "publication_create_issue_comment",
           body: %{"body" => body}
         }) do
      {:ok, %{status: status, body: comment}} when status in [200, 201] and is_map(comment) ->
        verify_comment(comment, expected_issue_url, body)

      {:ok, response} ->
        {:error, Access.github_status_error(response)}

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end

  defp find_or_create(request_fun, token, owner, repo, expected_issue_url, body, opts) do
    url = "#{expected_issue_url}/comments?per_page=100&sort=created&direction=desc"

    case request_fun.(%{
           method: :get,
           url: url,
           token: token,
           caller: "publication_find_issue_comment",
           freshness: :decision
         }) do
      {:ok, %{status: 200, body: comments}} when is_list(comments) ->
        exact = Enum.find(comments, &matching_comment?(&1, expected_issue_url, body, opts))
        workpad = Enum.find(comments, &matching_workpad?(&1, expected_issue_url, body, opts))
        context = %{owner: owner, repo: repo, issue_url: expected_issue_url, body: body, opts: opts}
        reuse_or_create(request_fun, token, context, exact, workpad)

      {:ok, response} ->
        {:error, Access.github_status_error(response)}

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end

  defp reuse_or_create(request_fun, token, context, exact, workpad) do
    case exact || workpad do
      %{"id" => id} when is_integer(id) and is_nil(exact) ->
        update(request_fun, token, context.owner, context.repo, context.issue_url, id, context.body, context.opts)

      %{"id" => id} when is_integer(id) ->
        verify_existing(request_fun, token, context.owner, context.repo, context.issue_url, id, context.body, context.opts)

      nil ->
        create(request_fun, token, context.issue_url, context.body)
    end
  end

  defp verify_existing(request_fun, token, owner, repo, issue_url, id, body, opts) do
    comment_url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues/comments/#{id}"

    with {:ok, comment} <- fetch(request_fun, token, comment_url),
         :ok <- validate_author(comment, opts),
         true <- Map.get(comment, "issue_url") == issue_url or {:error, :issue_comment_mismatch},
         {:ok, verified} <- verify_comment(comment, issue_url, body) do
      {:ok, verified}
    else
      false -> {:error, :issue_comment_mismatch}
      {:error, _reason} = error -> error
    end
  end

  defp matching_comment?(comment, issue_url, body, opts) do
    daemon_account = Keyword.get_lazy(opts, :daemon_account, &Config.daemon_account/0)

    is_binary(daemon_account) and is_map(comment) and comment["body"] == body and
      comment["issue_url"] == issue_url and get_in(comment, ["user", "login"]) == daemon_account and
      is_integer(comment["id"])
  end

  defp matching_workpad?(comment, issue_url, body, opts) do
    daemon_account = Keyword.get_lazy(opts, :daemon_account, &Config.daemon_account/0)

    has_workpad_content?(comment, body) and trusted_workpad_identity?(comment, issue_url, daemon_account) and
      (not Config.single_account?() or AgentMarker.marked?(comment["body"]))
  end

  defp has_workpad_content?(comment, body) do
    is_map(comment) and comment["body"] != body and AgentWorkpad.workpad?(body) and
      AgentWorkpad.workpad?(comment["body"])
  end

  defp trusted_workpad_identity?(comment, issue_url, daemon_account) do
    is_binary(daemon_account) and comment["issue_url"] == issue_url and
      get_in(comment, ["user", "login"]) == daemon_account and is_integer(comment["id"])
  end

  defp update(request_fun, token, owner, repo, expected_issue_url, comment_id, body, opts) do
    url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues/comments/#{comment_id}"

    with {:ok, existing} <- fetch(request_fun, token, url),
         :ok <- validate_author(existing, opts),
         true <- Map.get(existing, "issue_url") == expected_issue_url or {:error, :issue_comment_mismatch},
         {:ok, updated} <- patch(request_fun, token, url, body),
         {:ok, verified} <- fetch(request_fun, token, url),
         :ok <- validate_author(verified, opts),
         true <- Map.get(verified, "issue_url") == expected_issue_url or {:error, :issue_comment_mismatch},
         true <- Map.get(verified, "body") == body or {:error, :issue_comment_body_mismatch} do
      WriteThrough.issue_comment(verified)
      {:ok, Map.take(updated, ["id", "html_url", "body"])}
    else
      false -> {:error, :issue_comment_mismatch}
      {:error, _reason} = error -> error
    end
  end

  defp validate_author(comment, opts) do
    case Keyword.get_lazy(opts, :daemon_account, &Config.daemon_account/0) do
      author when is_binary(author) ->
        if get_in(comment, ["user", "login"]) == author,
          do: :ok,
          else: {:error, :issue_comment_author_mismatch}

      _ ->
        {:error, :daemon_identity_unavailable}
    end
  end

  defp fetch(request_fun, token, url) do
    case request_fun.(%{method: :get, url: url, token: token, caller: "publication_verify_issue_comment", freshness: :decision}) do
      {:ok, %{status: 200, body: comment}} when is_map(comment) -> {:ok, comment}
      {:ok, response} -> {:error, Access.github_status_error(response)}
      {:error, reason} -> {:error, Access.classify_error({:error, reason})}
    end
  end

  defp patch(request_fun, token, url, body) do
    case request_fun.(%{
           method: :patch,
           url: url,
           token: token,
           caller: "publication_update_issue_comment",
           body: %{"body" => body}
         }) do
      {:ok, %{status: 200, body: comment}} when is_map(comment) -> {:ok, comment}
      {:ok, response} -> {:error, Access.github_status_error(response)}
      {:error, reason} -> {:error, Access.classify_error({:error, reason})}
    end
  end

  defp verify_comment(comment, expected_issue_url, body) do
    cond do
      Map.get(comment, "issue_url") != expected_issue_url ->
        {:error, :issue_comment_mismatch}

      Map.get(comment, "body") != body ->
        {:error, :issue_comment_body_mismatch}

      not is_integer(Map.get(comment, "id")) ->
        {:error, :invalid_issue_comment_response}

      true ->
        WriteThrough.issue_comment(comment)
        {:ok, Map.take(comment, ["id", "html_url", "body", "issue_url", "updated_at"])}
    end
  end
end
