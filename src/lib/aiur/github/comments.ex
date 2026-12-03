defmodule Aiur.GitHub.Comments do
  @moduledoc """
  GitHub issue and pull request comment domain.
  """

  require Logger
  alias Aiur.Codeowners
  alias Aiur.GitHub.{Access, AgentMarker, WriteThrough}

  @spec create_comment(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def create_comment(issue_number, body, opts \\ [])
      when is_binary(issue_number) and is_binary(body) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token() do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues/#{issue_number}/comments"
      # Single-account mode has no other way to tell this comment from one the
      # operator typed under the same login, so the provenance has to be written
      # into the body at the moment it is posted — after that the fact is gone.
      # A no-op on separate-account installs (`AgentMarker.stamp/1` returns the
      # body unchanged), so no existing comment body shape changes.
      body = AgentMarker.stamp(body)

      case request_fun.(%{method: :post, url: url, token: token, body: %{"body" => body}}) do
        # GitHub answers a comment creation with the comment it created, so the
        # new state is already in hand and re-reading it later would be paying
        # twice for one fact. Depositing it also marks it processed at its own
        # `updated_at`, which is what stops the delivery GitHub sends moments
        # later from waking an agent for a comment the agent itself posted.
        {:ok, %{status: status, body: comment}} when status in [200, 201] ->
          WriteThrough.issue_comment(comment)
          :ok

        {:ok, %{status: status}} when status in [200, 201] ->
          :ok

        {:ok, %{status: status} = response} ->
          Logger.error("GitHub create_comment failed status=#{status}")
          {:error, Access.github_status_error(response)}

        {:error, reason} ->
          {:error, Access.classify_error({:error, reason})}
      end
    end
  end

  @spec fetch_recent_repo_review_comments(keyword()) :: {:ok, [map()]} | {:error, term()}
  def fetch_recent_repo_review_comments(opts \\ []) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      query = repo_comment_stream_query(opts)
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls/comments?#{query}"
      fetch_repo_comment_stream(request_fun, token, url, [])
    end
  end

  @spec fetch_recent_repo_review_comments_conditional(keyword()) ::
          {:ok, [map()], String.t() | nil} | {:not_modified, String.t() | nil} | {:error, term()}
  def fetch_recent_repo_review_comments_conditional(opts \\ []) do
    fetch_recent_repo_comment_stream_conditional("pulls/comments", opts)
  end

  @spec fetch_recent_repo_issue_comments(keyword()) :: {:ok, [map()]} | {:error, term()}
  def fetch_recent_repo_issue_comments(opts \\ []) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      query = repo_comment_stream_query(opts)
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues/comments?#{query}"
      fetch_repo_comment_stream(request_fun, token, url, [])
    end
  end

  @spec fetch_recent_repo_issue_comments_conditional(keyword()) ::
          {:ok, [map()], String.t() | nil} | {:not_modified, String.t() | nil} | {:error, term()}
  def fetch_recent_repo_issue_comments_conditional(opts \\ []) do
    fetch_recent_repo_comment_stream_conditional("issues/comments", opts)
  end

  @doc """
  Fetches an issue's comments with `If-None-Match` support.

  This is the only reader of the issue-comments endpoint; the unconditional
  `fetch_issue_comments/2` was retired (#2326) so no new call site could pick a
  full-price read by accident. A `304` does not look like an API failure and does
  not force a second request for an unchanged list.
  """
  @spec fetch_issue_comments_conditional(String.t() | integer(), keyword()) ::
          {:ok, [map()], String.t() | nil} | {:not_modified, String.t() | nil} | {:error, term()}
  def fetch_issue_comments_conditional(issue_number, opts \\ []) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      query = comment_query(opts)
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues/#{issue_number}/comments?#{query}"
      etag = Keyword.get(opts, :etag)
      request = %{method: :get, url: url, token: token}
      request = if is_binary(etag) and etag != "", do: Map.put(request, :etag, etag), else: request

      case request_fun.(request) do
        {:ok, %{status: 200, body: body} = response} when is_list(body) ->
          # An issue's own comment list is oldest-first, so a new comment lands
          # on the LAST page and page 1 becomes effectively immutable past 100
          # comments. A page-1 ETag therefore cannot answer "did the list
          # change?" (see website/docs-app/apis/github.md), and the validator is
          # kept only for single-page reads; once the list paginates it is
          # dropped so the next read is unconditional — correct beats quietly
          # wrong.
          conditional_stream_pages(request_fun, token, response, body, etag, issue_comment_page_size(opts))

        {:ok, %{status: 304} = response} ->
          {:not_modified, Access.header(Map.get(response, :headers, []), "etag") || etag}

        {:ok, %{status: _status} = response} ->
          {:error, Access.github_status_error(response)}

        {:error, reason} ->
          {:error, Access.classify_error({:error, reason})}
      end
    end
  end

  @spec fetch_classified_issue_comments(String.t() | integer(), keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_classified_issue_comments(issue_number, opts \\ []) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(),
         context when is_map(context) <- Codeowners.repo_ownership(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues/#{issue_number}/comments?per_page=100"

      case fetch_repo_comment_stream(request_fun, token, url, [], caller: "classified_issue_comments") do
        {:ok, comments} ->
          {:ok, Enum.map(comments, &Codeowners.classify_comment(&1, context, opts))}

        {:error, _reason} = error ->
          error
      end
    end
  end

  @spec repo_comment_stream_query(keyword()) :: String.t()
  def repo_comment_stream_query(opts) do
    %{"sort" => "updated", "direction" => Keyword.get(opts, :direction, "desc"), "per_page" => "100"}
    |> Access.maybe_put_query("since", Keyword.get(opts, :since))
    |> URI.encode_query()
  end

  @spec fetch_repo_comment_stream(function(), String.t(), String.t() | nil, [map()], keyword()) ::
          {:ok, [map()]} | {:error, term()}
  def fetch_repo_comment_stream(request_fun, token, url, acc, opts \\ [])

  def fetch_repo_comment_stream(_request_fun, _token, nil, acc, _opts), do: {:ok, acc}

  def fetch_repo_comment_stream(request_fun, token, url, acc, opts) do
    request = Access.put_caller(%{method: :get, url: url, token: token}, opts)

    case request_fun.(request) do
      {:ok, %{status: 200, body: body, headers: headers}} when is_list(body) ->
        next = Access.parse_next_page_url(headers)
        fetch_repo_comment_stream(request_fun, token, next, acc ++ body, opts)

      {:ok, %{status: 200, body: body}} when is_list(body) ->
        {:ok, acc ++ body}

      {:ok, %{status: _status} = response} ->
        {:error, Access.github_status_error(response)}

      {:error, {:aiur, :locally_held, _hold}} = error ->
        error

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end

  defp fetch_recent_repo_comment_stream_conditional(path, opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/#{path}?#{repo_comment_stream_query(opts)}"
      etag = Keyword.get(opts, :etag)
      request = %{method: :get, url: url, token: token}
      request = if is_binary(etag) and etag != "", do: Map.put(request, :etag, etag), else: request

      case request_fun.(request) do
        {:ok, %{status: 200, body: body} = response} when is_list(body) ->
          repo_stream_pages(Keyword.get(opts, :direction), request_fun, token, response, body, etag)

        {:ok, %{status: 304} = response} ->
          {:not_modified, Access.header(Map.get(response, :headers, []), "etag") || etag}

        {:ok, %{status: _status} = response} ->
          {:error, Access.github_status_error(response)}

        {:error, reason} ->
          {:error, Access.classify_error({:error, reason})}
      end
    end
  end

  defp repo_stream_pages("asc", request, token, response, body, _etag), do: ascending_stream_pages(request, token, response, body, 5)

  defp repo_stream_pages(_direction, request, token, response, body, etag),
    do: conditional_stream_pages(request, token, response, body, etag, :stream)

  # An ascending stream can gain a later page without changing its first
  # page. Keep validators only for a partial first page.
  defp ascending_stream_pages(_request, _token, response, body, _pages_left) when length(body) < 100,
    do: {:ok, body, Access.header(Map.get(response, :headers, []), "etag")}

  defp ascending_stream_pages(_request, _token, _response, body, 1), do: {:ok, body, nil}

  defp ascending_stream_pages(request, token, response, body, pages_left) do
    next = Access.parse_next_page_url(Map.get(response, :headers, []))
    with {:ok, rest} <- ascending_next(request, token, next, pages_left - 1), do: {:ok, body ++ rest, nil}
  end

  defp ascending_next(_request, _token, nil, _pages_left), do: {:ok, []}

  defp ascending_next(request, token, next, pages_left) do
    case request.(%{method: :get, url: next, token: token}) do
      {:ok, %{status: 200, body: body} = response} when is_list(body) ->
        ascending_stream_pages(request, token, response, body, pages_left) |> drop_stream_validator()

      {:ok, response} ->
        {:error, Access.github_status_error(response)}

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end

  defp drop_stream_validator({:ok, comments, _etag}), do: {:ok, comments}
  defp drop_stream_validator(error), do: error

  # Drains the remaining pages of a conditional comment-stream read and pairs
  # the full list with a retained validator (falling back to the cached one when
  # GitHub omits it), so the caller keeps a usable cache entry either way.
  #
  # The first-page ETag vouches for newest-first streams. An oldest-first
  # issue list can retain it only when the first page has room for another
  # comment. A full final page can acquire a successor without changing.
  defp conditional_stream_pages(request_fun, token, response, body, etag, validator_scope) do
    next = Access.parse_next_page_url(Map.get(response, :headers, []))

    with {:ok, comments} <- fetch_repo_comment_stream(request_fun, token, next, body) do
      retained =
        if validator_scope == :stream or (is_nil(next) and length(body) < validator_scope) do
          Access.header(Map.get(response, :headers, []), "etag") || etag
        else
          nil
        end

      {:ok, comments, retained}
    end
  end

  defp issue_comment_page_size(opts) do
    case Integer.parse(to_string(Keyword.get(opts, :per_page, 100))) do
      {size, ""} when size > 0 -> min(size, 100)
      _ -> 0
    end
  end

  @spec comment_query(keyword()) :: String.t()
  def comment_query(opts) do
    %{"per_page" => Keyword.get(opts, :per_page, 100), "page" => Keyword.get(opts, :page, 1)}
    |> Access.maybe_put_query("since", Keyword.get(opts, :since))
    |> URI.encode_query()
  end
end
