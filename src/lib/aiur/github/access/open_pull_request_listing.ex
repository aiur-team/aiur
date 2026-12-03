defmodule Aiur.GitHub.Access.OpenPullRequestListing do
  @moduledoc "Shares compact, independently revalidated pages of the open pull request listing."

  alias Aiur.GitHub.Access

  @page_size 30
  @projection_version 3
  @resource :branch_pull_request_listing_all

  @spec fetch(String.t() | nil, keyword(), Access.freshness(), String.t()) :: {:ok, [map()]} | {:error, term()}
  def fetch(repo, opts, freshness, caller) do
    with {:ok, {owner, name}} <- Access.parse_repo() do
      url = "#{Access.base_url()}/repos/#{owner}/#{name}/pulls?per_page=#{@page_size}&state=open"
      fetch_page(repo, url, 1, [], {opts, freshness, caller})
    end
  end

  @spec cached(String.t()) :: {:ok, [map()], integer()} | :miss
  def cached(repo) do
    case Access.fetch_resource(key(repo, 1)) do
      {:ok, entry} -> cached_pages(repo, 1, entry, [], entry.fetched_at_ms)
      :miss -> legacy_listing(repo)
    end
  end

  defp cached_pages(repo, page, %{data: %{"pulls" => pulls, "next" => next}, fetched_at_ms: at}, pages, oldest) when is_integer(at) do
    pages = [pulls | pages]
    oldest = min(at, oldest)

    if is_nil(next) do
      {:ok, join_pages(pages), oldest}
    else
      case Access.fetch_resource(key(repo, page + 1)) do
        {:ok, entry} -> cached_pages(repo, page + 1, entry, pages, oldest)
        :miss -> :miss
      end
    end
  end

  defp cached_pages(_repo, _page, _entry, _pages, _oldest), do: :miss

  defp legacy_listing(repo) do
    case Access.fetch_resource(Access.key_for_repo(@resource, repo, "open")) do
      {:ok, %{data: pulls, fetched_at_ms: at}} when is_list(pulls) and is_integer(at) -> {:ok, pulls, at}
      _ -> :miss
    end
  end

  defp fetch_page(_repo, nil, _page, pages, _context), do: {:ok, join_pages(pages)}

  defp fetch_page(repo, url, page, pages, {opts, freshness, caller} = context) do
    key = key(repo, page)

    fetcher = fn fetch_opts ->
      with {:ok, token} <- Access.require_token(opts) do
        request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
        request_page(request, url, token, caller, projection_etag(key, fetch_opts[:etag]))
      end
    end

    with {:ok, %{"pulls" => pulls, "next" => next}, _meta} <-
           Access.resource_need(key, fetcher, freshness: freshness, reason: "open pull request listing", caller: caller, refusal_ttl_ms: 60_000) do
      fetch_page(repo, next, page + 1, [pulls | pages], context)
    end
  end

  defp projection_etag(_key, nil), do: nil

  defp projection_etag(key, etag) do
    case Access.fetch_resource(key) do
      {:ok, %{data: %{"projection" => @projection_version}}} -> etag
      _old_projection -> nil
    end
  end

  defp request_page(request, url, token, caller, etag) do
    call = %{method: :get, url: url, token: token, caller: caller}
    call = if is_binary(etag) and etag != "", do: Map.put(call, :etag, etag), else: call

    case request.(call) do
      {:ok, %{status: 200, body: pulls} = response} when is_list(pulls) ->
        headers = Map.get(response, :headers, [])
        next = Access.parse_next_page_url(headers)
        validator = page_validator(headers, next, length(pulls))
        {:ok, %{"pulls" => Enum.map(pulls, &project/1), "next" => next, "projection" => @projection_version}, validator}

      {:ok, %{status: 304} = response} ->
        {:not_modified, Access.header(Map.get(response, :headers, []), "etag") || etag}

      {:ok, %{status: _} = response} ->
        {:error, Access.github_status_error(response)}

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end

  # A full terminal page can gain a successor without changing its rows.
  defp page_validator(_headers, nil, @page_size), do: nil
  defp page_validator(headers, _next, _size), do: Access.header(headers, "etag")

  defp project(pull) do
    pull
    |> Map.take(~w(number node_id title body state draft html_url updated_at mergeable review_decision head_committed_at head base user labels))
    |> Map.replace_lazy("head", &project_head/1)
    |> Map.replace_lazy("base", &take_fields(&1, ~w(ref sha)))
    |> Map.replace_lazy("user", &take_fields(&1, ~w(login)))
    |> Map.replace_lazy("labels", &project_labels/1)
  end

  defp project_labels(labels) when is_list(labels), do: Enum.map(labels, &take_fields(&1, ["name"]))
  defp project_labels(labels), do: labels

  defp project_head(head) when is_map(head) do
    head
    |> Map.take(~w(ref sha repo))
    |> Map.replace_lazy("repo", &take_fields(&1, ~w(full_name)))
  end

  defp project_head(head), do: head

  defp take_fields(value, fields) when is_map(value), do: Map.take(value, fields)
  defp take_fields(value, _fields), do: value

  defp key(repo, page), do: Access.key_for_repo(@resource, repo, "open:#{page}")
  defp join_pages(pages), do: pages |> Enum.reverse() |> Enum.concat()
end
