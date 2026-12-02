defmodule AiurWeb.GithubWebhook do
  @moduledoc """
  Shared constants for the GitHub webhook receiver.

  The receiver spans three layers that must agree on the same request path: the
  endpoint's body reader (which caches raw bytes only for this path), the router
  route, and the verification plug. Keeping the path here means a rename cannot
  silently leave the body reader watching a stale path — which would fail closed
  and reject every delivery.
  """

  alias Plug.Conn

  @path "/api/v1/github/webhook"
  @path_info String.split(@path, "/", trim: true)
  @relay_path "/api/v1/gateway/github-webhook"
  @relay_path_info String.split(@relay_path, "/", trim: true)

  # GitHub refuses to deliver payloads larger than 25 MB, so anything above this
  # is not a delivery we could ever have signed. Scoping the cap to this reader
  # keeps the endpoint's default 8 MB parser limit intact for every other route.
  @max_body_bytes 25 * 1024 * 1024

  @raw_body_key :aiur_github_webhook_raw_body
  @admission_key :aiur_github_webhook_admission

  @doc "Canonical repo from the signed repository payload."
  @spec repository(map()) :: String.t() | nil
  def repository(%{"repository" => %{"full_name" => repo}}) when is_binary(repo), do: String.downcase(repo)
  def repository(_payload), do: nil

  @doc "Request path the receiver is mounted at."
  @spec path() :: String.t()
  def path, do: @path

  @doc "Authenticated gateway-to-gateway route."
  @spec relay_path() :: String.t()
  def relay_path, do: @relay_path

  @doc "Whether the body needs to be retained for HMAC verification."
  @spec signed_request?(Plug.Conn.t()) :: boolean()
  def signed_request?(%Plug.Conn{path_info: @relay_path_info}), do: true
  def signed_request?(conn), do: receiver_request?(conn)

  @doc "Largest delivery body the receiver will buffer for verification."
  @spec max_body_bytes() :: pos_integer()
  def max_body_bytes, do: @max_body_bytes

  @doc "`Plug.Conn` private key holding the cached raw request body."
  @spec raw_body_key() :: atom()
  def raw_body_key, do: @raw_body_key

  @doc """
  `Plug.Conn` private key holding the `Aiur.Webhooks.Ingest` admission result.

  The receiver records its admission decision here rather than acting on it, so
  the consumer that normalizes deliveries onto the firehose (W-3 of #1675) reads
  one already-deduplicated decision instead of re-deriving it.
  """
  @spec admission_key() :: atom()
  def admission_key, do: @admission_key

  @doc "True when `conn` targets the webhook receiver."
  @spec receiver_request?(Plug.Conn.t()) :: boolean()
  def receiver_request?(%Plug.Conn{path_info: @path_info}), do: true
  def receiver_request?(%Plug.Conn{}), do: false

  # GitHub sends either `application/json` — the parsed map is the payload — or
  # `application/x-www-form-urlencoded`, where the JSON body arrives as a single
  # `payload` field. Both content types are configured on the endpoint's parser,
  # so both reach here and both must resolve to the same map.
  #
  # The form branch is gated on the content type rather than on the presence of
  # a `payload` key: a JSON delivery whose body happened to carry a top-level
  # `payload` string would otherwise be decoded as a form and thrown away.
  @doc "Extracts the already parsed GitHub JSON or form payload."
  @spec payload(Plug.Conn.t()) :: {:ok, map()} | {:error, atom()}
  def payload(conn) do
    case {form_encoded?(conn), conn.body_params} do
      {true, %{"payload" => encoded}} when is_binary(encoded) -> decode_form_payload(encoded)
      {true, _params} -> {:error, :form_payload_missing}
      {false, %Conn.Unfetched{}} -> {:error, :body_not_parsed}
      {false, params} when is_map(params) -> {:ok, params}
    end
  end

  defp form_encoded?(conn) do
    case Conn.get_req_header(conn, "content-type") do
      [content_type | _rest] -> String.contains?(content_type, "application/x-www-form-urlencoded")
      [] -> false
    end
  end

  defp decode_form_payload(encoded) do
    case Jason.decode(encoded) do
      {:ok, payload} when is_map(payload) -> {:ok, payload}
      {:ok, _other} -> {:error, :form_payload_not_an_object}
      {:error, _reason} -> {:error, :form_payload_not_json}
    end
  end
end
