defmodule Aiur.Ownership.RestRead do
  @moduledoc """
  REST read of one ownership ref, used when GraphQL keeps answering a server error (#8822).

  Costs three Core requests (the repository id, the ref, then `owner.json` at its commit), or two
  when there is no ref. The result has the shape of the GraphQL read, so one parser decides both.
  """

  alias Aiur.GitHub.Access

  # The push fence reads inside its own process, so one GraphQL read plus these three requests
  # must stay inside its 60 s check timeout.
  @timeout_ms 5_000

  @spec read(function(), String.t(), String.t(), String.t()) :: {:ok, map()} | {:error, term()}
  def read(request_fun, token, repo_url, qualified_ref) do
    bounded = &request_fun.(Map.put(&1, :timeout_ms, @timeout_ms))
    get = &Access.fetch_json_map(bounded, token, repo_url <> &1, caller: "ownership_ref_read")

    # The repository read comes first: it proves a later 404 means "no such ref", not "no access".
    with {:ok, %{"node_id" => id}} when is_binary(id) <- get.(""),
         {:ok, head} <- head(get, qualified_ref) do
      {:ok, %{"data" => %{"repository" => %{"id" => id, "head" => head}}}}
    else
      {:ok, _body} -> {:error, :invalid_response}
      {:error, _} = error -> error
    end
  end

  defp head(get, "refs/" <> path) do
    case get.("/git/ref/" <> path) do
      {:ok, %{"object" => %{"sha" => oid}}} when is_binary(oid) -> record_at(get, oid)
      {:error, {:github, _, %{status: 404}}} -> {:ok, nil}
      {:ok, _body} -> {:error, :invalid_response}
      {:error, _} = error -> error
    end
  end

  # A commit without `owner.json` keeps no "file", so the parser reports it as undecodable.
  defp record_at(get, oid) do
    case get.("/contents/owner.json?ref=" <> URI.encode_www_form(oid)) do
      {:ok, %{"encoding" => "base64", "content" => content}} when is_binary(content) -> decode(oid, content)
      {:error, {:github, _, %{status: 404}}} -> {:ok, %{"oid" => oid}}
      {:ok, _body} -> {:error, :invalid_response}
      {:error, _} = error -> error
    end
  end

  defp decode(oid, content) do
    case Base.decode64(content, ignore: :whitespace) do
      {:ok, text} -> {:ok, %{"oid" => oid, "file" => %{"object" => %{"text" => text}}}}
      :error -> {:error, :invalid_response}
    end
  end
end
