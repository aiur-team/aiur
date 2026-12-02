defmodule Aiur.GitHub.MergeTransport do
  @moduledoc "Governed requests for daemon-managed merge decisions."

  alias Aiur.GitHub.{Access, LandingWithdrawal}
  alias Aiur.GitHub.CiReadiness.RepositoryReads

  @spec require_token(keyword()) :: {:ok, String.t()} | {:error, term()}
  defdelegate require_token(opts), to: Access

  @spec withdraw(pos_integer(), keyword()) :: {:ok, [atom()]} | {:error, term(), [atom()]}
  defdelegate withdraw(number, opts), to: LandingWithdrawal

  @doc "Uncached daemon transport for decisions made from live merge facts."
  @spec request(String.t(), keyword(), String.t(), String.t(), map() | nil) :: {:ok, term()} | {:error, term()}
  def request(token, opts, method, path, body) do
    method = %{"get" => :get, "post" => :post, "put" => :put}[method]
    url = if path == "graphql", do: Access.graphql_url(), else: "#{Access.base_url()}/#{path}"
    request = %{method: method, url: url, token: token, body: body, caller: Keyword.fetch!(opts, :caller), freshness: :decision}
    request = if opts[:credential_pinned?], do: Map.put(request, :credential_pinned?, true), else: request

    response = Keyword.get(opts, :request_fun, &Access.default_request_fun/1).(request)
    decode_decision(response, request.caller)
  end

  defp decode_decision({:ok, %{status: 403} = response}, "local_merge_queue"), do: {:error, RepositoryReads.required_check_error(response)}

  defp decode_decision(response, _caller) do
    case response do
      {:ok, %{status: status, body: body}} when status in 200..299 -> decode(body)
      {:ok, %{status: 404}} -> {:error, "GitHub 404: not found"}
      {:ok, %{status: status}} -> {:error, {:github_status, status}}
      {:error, _} = error -> error
    end
  end

  defp decode(body) when is_binary(body), do: Jason.decode(body)
  defp decode(body), do: {:ok, body}
end
