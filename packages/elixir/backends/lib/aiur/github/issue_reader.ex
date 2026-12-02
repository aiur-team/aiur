defmodule Aiur.GitHub.IssueReader do
  @moduledoc """
  Reads GitHub issues through a caller-owned transport. The caller controls
  credential use, quota admission and response caching.
  """

  alias Aiur.GitHub.IssuePayload

  @type request :: %{method: :get, url: String.t(), token: String.t(), caller: String.t()}
  @type transport :: (request() -> {:ok, map()} | {:error, term()})
  @type context :: %{issue: IssuePayload.context(), api_root: String.t(), token: String.t(), request: transport()}
  @type reason :: {:http, map()} | {:request, term()}

  @spec fetch_by_ids([String.t()], context()) :: {:ok, [Aiur.Issue.t()]} | {:error, reason()}
  def fetch_by_ids(ids, ctx) do
    %{owner: owner, repo: repo} = ctx.issue

    ids
    |> Enum.reduce_while({:ok, []}, fn id, {:ok, issues} ->
      url = "#{ctx.api_root}/repos/#{owner}/#{repo}/issues/#{id}"
      reduce_fetch(url, ctx, issues)
    end)
    |> case do
      {:ok, issues} -> {:ok, Enum.reverse(issues)}
      error -> error
    end
  end

  @doc false
  @spec reduce_fetch(String.t(), context(), [Aiur.Issue.t()]) :: {:cont, {:ok, [Aiur.Issue.t()]}} | {:halt, {:error, reason()}}
  def reduce_fetch(url, ctx, issues) do
    case ctx.request.(%{method: :get, url: url, token: ctx.token, caller: "issue_by_id"}) do
      {:ok, %{status: 200, body: body} = response} when is_map(body) ->
        revision = response_header(Map.get(response, :headers, []), "etag")
        {:cont, {:ok, [IssuePayload.normalize_issue(body, ctx.issue, revision) | issues]}}

      {:ok, %{status: 404}} ->
        {:cont, {:ok, issues}}

      {:ok, %{status: _status} = response} ->
        {:halt, {:error, {:http, response}}}

      {:error, reason} ->
        {:halt, {:error, {:request, reason}}}
    end
  end

  @spec response_header(term(), String.t()) :: String.t() | nil
  def response_header(headers, name) when is_list(headers) do
    Enum.find_value(headers, fn
      {key, value} when is_binary(key) ->
        if String.downcase(key) == name, do: header_value(value)

      _ ->
        nil
    end)
  end

  def response_header(headers, name) when is_map(headers) do
    Enum.find_value(headers, fn {key, value} ->
      if String.downcase(to_string(key)) == name, do: header_value(value)
    end)
  end

  def response_header(_headers, _name), do: nil

  defp header_value([value | _]), do: header_value(value)
  defp header_value(value) when is_binary(value), do: value
  defp header_value(_value), do: nil
end
