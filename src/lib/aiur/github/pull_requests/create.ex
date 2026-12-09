defmodule Aiur.GitHub.PullRequests.Create do
  @moduledoc "Creates or reuses the open pull request for a daemon-published ticket branch."

  alias Aiur.GitHub.Access

  @spec create(String.t(), String.t(), String.t(), String.t(), String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def create(head_sha, head, base, title, body, opts \\ []) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- token(opts) do
      request_fun = Keyword.get(opts, :request_fun) || (&Access.default_request_fun/1)

      params =
        URI.encode_query(%{
          "state" => "open",
          "head" => "#{owner}:#{head}",
          "per_page" => "100"
        })

      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls?#{params}"

      case find_open(request_fun, token, url, head_sha) do
        {:ok, nil} ->
          create_and_verify(%{
            request_fun: request_fun,
            token: token,
            owner: owner,
            repo: repo,
            head_sha: head_sha,
            head: head,
            base: base,
            title: title,
            body: body,
            url: url
          })

        {:ok, existing} ->
          update_existing(%{
            request_fun: request_fun,
            token: token,
            owner: owner,
            repo: repo,
            existing: existing,
            head_sha: head_sha,
            base: base,
            title: title,
            body: body
          })

        error ->
          error
      end
    end
  end

  defp create_and_verify(params) do
    with {:ok, _created} <- create_new(params),
         {:ok, created} <- find_open(params.request_fun, params.token, params.url, params.head_sha),
         :ok <- validate_base(created, params.base),
         {:ok, body} <- matching_body(created, params.body) do
      {:ok, Map.put(created, "body", body)}
    else
      error -> error
    end
  end

  defp find_open(request_fun, token, url, head_sha) do
    find_open(request_fun, token, url, head_sha, false)
  end

  defp find_open(_request_fun, _token, nil, _head_sha, seen_pull_request?),
    do: if(seen_pull_request?, do: {:error, :pull_request_head_mismatch}, else: {:ok, nil})

  defp find_open(request_fun, token, url, head_sha, seen_pull_request?) do
    case request_fun.(%{method: :get, url: url, token: token, caller: "publication_find_pull_request", freshness: :decision}) do
      {:ok, %{status: 200, body: pulls} = response} when is_list(pulls) ->
        case Enum.find(pulls, &(get_in(&1, ["head", "sha"]) == head_sha)) do
          nil ->
            find_open(
              request_fun,
              token,
              Access.parse_next_page_url(Map.get(response, :headers, [])),
              head_sha,
              seen_pull_request? or pulls != []
            )

          pr ->
            {:ok, pr}
        end

      {:ok, response} ->
        {:error, Access.github_status_error(response)}

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end

  defp update_existing(params) do
    body = params.body

    with {:ok, pr} <- valid_result(params.existing, params.head_sha),
         :ok <- validate_base(pr, params.base),
         {:ok, _updated} <- update_body(params.request_fun, params.token, params.owner, params.repo, pr, params.title, params.body),
         {:ok, verified} <- refetch(params.request_fun, params.token, params.owner, params.repo, pr["number"], params.head_sha),
         :ok <- validate_base(verified, params.base),
         {:ok, ^body} <- matching_body(verified, body) do
      {:ok, verified}
    else
      {:ok, _other_body} -> {:error, :pull_request_body_mismatch}
      error -> error
    end
  end

  defp validate_base(pr, base) do
    if get_in(pr, ["base", "ref"]) == base,
      do: :ok,
      else: {:error, :pull_request_base_mismatch}
  end

  defp update_body(request_fun, token, owner, repo, %{"number" => number} = pr, title, body) do
    if pr["title"] == title and pr["body"] == body do
      {:ok, pr}
    else
      request = %{
        method: :patch,
        url: "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls/#{number}",
        token: token,
        caller: "publication_update_pull_request",
        body: %{"title" => title, "body" => body}
      }

      case request_fun.(request) do
        {:ok, %{status: 200, body: response}} when is_map(response) -> valid_result(response, get_in(pr, ["head", "sha"]))
        {:ok, response} -> {:error, Access.github_status_error(response)}
        {:error, reason} -> {:error, Access.classify_error({:error, reason})}
      end
    end
  end

  defp refetch(request_fun, token, owner, repo, number, head_sha) do
    url = "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls/#{number}"

    case request_fun.(%{method: :get, url: url, token: token, caller: "publication_verify_pull_request", freshness: :decision}) do
      {:ok, %{status: 200, body: pr}} when is_map(pr) -> valid_result(pr, head_sha)
      {:ok, response} -> {:error, Access.github_status_error(response)}
      {:error, reason} -> {:error, Access.classify_error({:error, reason})}
    end
  end

  defp matching_body(%{"body" => body}, expected) when body == expected, do: {:ok, body}
  defp matching_body(_pr, _expected), do: {:error, :pull_request_body_mismatch}

  defp create_new(%{request_fun: request_fun, token: token, owner: owner, repo: repo, head_sha: head_sha, head: head, base: base, title: title, body: body}) do
    url = "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls"

    request = %{
      method: :post,
      url: url,
      token: token,
      caller: "publication_create_pull_request",
      body: %{"title" => title, "head" => head, "base" => base, "body" => body, "draft" => true}
    }

    case request_fun.(request) do
      {:ok, %{status: status, body: pr}} when status in [200, 201] and is_map(pr) -> valid_result(pr, head_sha)
      {:ok, %{status: _status} = response} -> {:error, Access.github_status_error(response)}
      {:error, reason} -> {:error, Access.classify_error({:error, reason})}
    end
  end

  defp token(opts) do
    case Keyword.get(opts, :token) do
      token when is_binary(token) and token != "" -> {:ok, token}
      _ -> {:error, :daemon_credential_unavailable}
    end
  end

  defp valid_result(%{"html_url" => url, "number" => number} = pr, sha) when is_binary(url) and is_integer(number) do
    case get_in(pr, ["head", "sha"]) do
      ^sha -> {:ok, pr}
      _ -> {:error, :pull_request_head_mismatch}
    end
  end

  defp valid_result(_pr, _sha), do: {:error, :invalid_pull_request_response}
end
