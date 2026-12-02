defmodule Aiur.Claude.HookToken do
  @moduledoc false

  @purpose "aiur-claude-hook-v1:"

  @doc false
  @spec secret_key_base() :: String.t() | nil
  def secret_key_base do
    if Process.whereis(AiurWeb.Endpoint) do
      AiurWeb.EndpointConfig.get(:secret_key_base)
    else
      Application.get_env(:aiur, AiurWeb.Endpoint, []) |> Keyword.get(:secret_key_base)
    end
  end

  @doc "Derive the lifecycle-hook bearer credential for one issue identifier."
  @spec derive(String.t(), String.t()) :: String.t()
  def derive(identifier, secret) when is_binary(identifier) and is_binary(secret) do
    :crypto.mac(:hmac, :sha256, secret, @purpose <> identifier)
    |> Base.url_encode64(padding: false)
  end

  @doc "Check an Authorization header against the identifier-scoped credential."
  @spec authorized?(String.t(), [String.t()]) :: boolean()
  def authorized?(identifier, headers) do
    authorized?(identifier, headers, secret_key_base())
  end

  @doc false
  @spec authorized?(String.t(), [String.t()], term()) :: boolean()
  def authorized?(identifier, ["Bearer " <> supplied], secret)
      when is_binary(identifier) and is_binary(secret) and byte_size(secret) >= 64 do
    Plug.Crypto.secure_compare(derive(identifier, secret), supplied)
  end

  def authorized?(_identifier, _headers, _secret), do: false
end
