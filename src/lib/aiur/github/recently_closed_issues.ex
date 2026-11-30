defmodule Aiur.GitHub.RecentlyClosedIssues do
  @moduledoc "Reads a complete issue listing for intake, including a bounded window of closed tickets."

  alias Aiur.GitHub.Access

  @window_days 14
  @page_limit 100

  @spec fetch({String.t(), String.t()}, keyword()) :: {:ok, [map()]} | {:error, term()}
  def fetch(repository, opts), do: fetch_state(repository, :closed, opts)

  @spec fetch_open({String.t(), String.t()}, keyword()) :: {:ok, [map()]} | {:error, term()}
  def fetch_open(repository, opts), do: fetch_state(repository, :open, opts)

  defp fetch_state({owner, repo}, state, opts) do
    with {:ok, token} <- Access.require_token(opts) do
      cutoff = opts |> Keyword.get_lazy(:now, &DateTime.utc_now/0) |> DateTime.add(-@window_days, :day)
      query = [state: state, sort: "updated", direction: "desc", per_page: 100]
      query = URI.encode_query(if state == :closed, do: Keyword.put(query, :since, DateTime.to_iso8601(cutoff)), else: query)
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/issues?#{query}"
      request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      pages(%{request: request, token: token, url: url, cutoff: if(state == :closed, do: cutoff), caller: "ticket_intake_#{state}_issues"}, 1, %{})
    end
  end

  defp pages(_context, page, _acc) when page > @page_limit, do: {:error, :incomplete_ticket_intake_listing}

  defp pages(context, page, acc) do
    url = "#{context.url}&page=#{page}"

    case context.request.(%{method: :get, url: url, token: context.token, caller: context.caller}) do
      {:ok, %{status: 200, body: rows} = response} when is_list(rows) ->
        acc = Enum.reduce(rows, acc, &add_recent(&1, &2, context.cutoff))

        if Access.parse_next_page_url(Map.get(response, :headers, [])),
          do: pages(context, page + 1, acc),
          else: {:ok, Map.values(acc)}

      {:ok, response} ->
        {:error, Access.github_status_error(response)}

      {:error, _reason} = error ->
        error
    end
  end

  defp add_recent(%{"pull_request" => _}, acc, _cutoff), do: acc

  defp add_recent(%{"number" => number} = issue, acc, nil) when is_integer(number), do: Map.put_new(acc, number, issue)

  defp add_recent(%{"number" => number, "closed_at" => closed_at} = issue, acc, cutoff) when is_integer(number) and is_binary(closed_at) do
    with {:ok, closed_at, _offset} <- DateTime.from_iso8601(closed_at),
         false <- DateTime.before?(closed_at, cutoff) do
      Map.put_new(acc, number, issue)
    else
      _ -> acc
    end
  end

  defp add_recent(_issue, acc, _cutoff), do: acc
end
