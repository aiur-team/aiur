defmodule Aiur.GitHub.IssueLookup do
  alias Aiur.GitHub.{Access, Config}
  @moduledoc false

  @spec find(String.t(), keyword()) :: {:ok, map() | nil} | {:error, term()}
  def find(marker, opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(), {:ok, token} <- Access.require_token(opts) do
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues?state=all&sort=created&direction=desc&per_page=100"
      url = if opts[:since], do: url <> "&since=" <> URI.encode_www_form(opts[:since]), else: url
      cutoff = parse_timestamp(opts[:since])

      pages(url, marker, token, Keyword.get(opts, :request_fun, &Access.default_request_fun/1), %{
        caller: Keyword.get(opts, :caller, "experiment_analysis_reconcile"),
        cutoff: cutoff,
        remaining: if(cutoff, do: :bounded_by_creation, else: 10),
        seen: %{},
        body_prefix?: Keyword.get(opts, :body_prefix, false),
        author: if(opts[:body_prefix], do: Config.daemon_account())
      })
    end
  end

  defp pages(nil, _marker, _token, _request, _pagination), do: {:ok, nil}
  defp pages(_url, _marker, _token, _request, %{remaining: 0}), do: {:error, :incomplete_issue_lookup}

  defp pages(url, marker, token, request, pagination) do
    if Map.has_key?(pagination.seen, url) do
      {:error, :incomplete_issue_lookup}
    else
      fetch_page(url, marker, token, request, %{pagination | seen: Map.put(pagination.seen, url, true)})
    end
  end

  defp fetch_page(url, marker, token, request, pagination) do
    case request.(%{method: :get, url: url, token: token, caller: pagination.caller}) do
      {:ok, %{status: 200, body: rows} = response} when is_list(rows) ->
        {eligible, older} = Enum.split_while(rows, &(not before_cutoff?(&1, pagination.cutoff)))
        next = if older == [], do: Access.parse_next_page_url(Map.get(response, :headers, []))
        resolve(eligible, marker, token, request, pagination, next)

      {:ok, response} ->
        {:error, Access.github_status_error(response)}

      {:error, _reason} = error ->
        error
    end
  end

  defp resolve(rows, marker, token, request, pagination, next) do
    matches = Enum.filter(rows, &matches?(&1, marker, pagination))

    case matches do
      [%{"number" => number, "html_url" => url}] when is_integer(number) and number > 0 and is_binary(url) -> {:ok, %{"number" => number, "url" => url}}
      [] -> pages(next, marker, token, request, %{pagination | remaining: advance(pagination.remaining)})
      _invalid -> {:error, :ambiguous_issue_lookup}
    end
  end

  defp matches?(%{"body" => body} = row, marker, pagination) when is_binary(body) do
    not Map.has_key?(row, "pull_request") and match_body?(body, marker, pagination.body_prefix?) and match_author?(row, pagination.author)
  end

  defp matches?(_row, _marker, _pagination), do: false

  defp match_author?(_row, nil), do: true

  defp match_author?(row, author) do
    case get_in(row, ["user", "login"]) do
      login when is_binary(login) -> String.downcase(login) == String.downcase(author)
      _missing -> false
    end
  end

  defp match_body?(body, marker, true), do: body == marker or String.starts_with?(body, marker <> "\n")
  defp match_body?(body, marker, false), do: String.contains?(body, marker)

  # GitHub's since parameter filters updated_at, not created_at. The descending
  # creation order supplies the actual boundary, even when old issues were updated.
  defp before_cutoff?(_row, nil), do: false

  defp before_cutoff?(row, cutoff) do
    case parse_timestamp(row["created_at"]) do
      nil -> false
      created -> DateTime.compare(created, cutoff) == :lt
    end
  end

  defp parse_timestamp(value) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, timestamp, _offset} -> timestamp
      _invalid -> nil
    end
  end

  defp parse_timestamp(_value), do: nil
  defp advance(:bounded_by_creation), do: :bounded_by_creation
  defp advance(remaining), do: remaining - 1
end
