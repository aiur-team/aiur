defmodule Aiur.Webhooks.RelayTransport do
  @moduledoc false

  import Bitwise

  alias Aiur.Gateway.Registry
  alias Aiur.Project.Context
  alias AiurWeb.GithubWebhook

  @spec send_delivery(String.t(), Aiur.Webhooks.Relay.delivery()) :: :ok | :retry | {:refused, :invalid_origin | :non_tailnet_host}
  def send_delivery(peer, delivery) do
    with {:ok, %{instances: entries, last_error: nil}} <- Registry.get(),
         %{"url" => url, "gateway_id" => gateway_id} = entry <- entries[peer],
         true <- is_binary(gateway_id),
         {:ok, origin} <- approved_origin(url),
         token when is_binary(token) <- token(entry),
         true <- Regex.match?(~r/\A[A-Za-z0-9._~+\/=\-]+\z/, token) do
      send_request(origin, gateway_id, entry["tls_pin_sha256"], token, delivery)
    else
      {:refused, _reason} = refusal -> refusal
      _unavailable -> :retry
    end
  end

  defp send_request(origin, gateway_id, pin, token, delivery) do
    headers = [
      {"authorization", "Bearer " <> token},
      {"x-aiur-gateway-id", gateway_id},
      {"x-aiur-received-at", Integer.to_string(delivery.received_at)}
      | delivery.headers
    ]

    url = URI.to_string(%{origin | path: GithubWebhook.relay_path()})

    case Req.post(url, body: delivery.body, headers: headers, redirect: false, retry: false, receive_timeout: 6_000, connect_options: tls_options(pin)) do
      {:ok, %{status: 202, body: %{"status" => "accepted", "gateway_id" => ^gateway_id}}} -> :ok
      _no_ack -> :retry
    end
  end

  defp approved_origin(url) do
    case URI.new(url) do
      {:ok, %URI{scheme: "https", host: host, userinfo: nil, query: nil, fragment: nil, path: path} = uri}
      when is_binary(host) and host != "" and path in [nil, "", "/"] ->
        host = String.downcase(host)

        if tailnet_host?(host) or host in allowed_hosts(),
          do: {:ok, uri},
          else: {:refused, :non_tailnet_host}

      _invalid ->
        {:refused, :invalid_origin}
    end
  end

  defp tailnet_host?(host) do
    String.ends_with?(host, ".ts.net") or
      match?({:ok, {100, second, _, _}} when second in 64..127, :inet.parse_ipv4strict_address(String.to_charlist(host)))
  end

  defp allowed_hosts do
    case Context.without(&Aiur.Config.settings/0) do
      {:ok, settings} -> Enum.map(settings.webhooks.relay_allowed_hosts || [], &String.downcase/1)
      _unavailable -> []
    end
  end

  defp token(%{"token_file" => path}) do
    if Path.type(path) == :absolute or String.starts_with?(path, "~/") do
      file = Path.expand(path)

      with {:ok, %{type: :regular, mode: mode}} when band(mode, 0o777) == 0o600 <- File.stat(file),
           {:ok, value} <- File.read(file) do
        String.trim_trailing(value, "\n")
      else
        _unavailable -> nil
      end
    end
  end

  defp token(%{"token_env" => "AIUR_TOKEN_" <> _ = name}), do: System.get_env(name)
  defp token(_entry), do: nil

  defp tls_options(nil), do: [timeout: 2_000]

  defp tls_options(pin) do
    [timeout: 2_000, transport_opts: [verify_fun: {&verify_pin/3, pin}]]
  end

  defp verify_pin(cert, :valid_peer, pin) do
    {:Certificate, tbs, _, _} = cert |> then(&:public_key.pkix_encode(:OTPCertificate, &1, :otp)) |> :public_key.pkix_decode_cert(:plain)
    spki = :public_key.der_encode(:SubjectPublicKeyInfo, elem(tbs, 7))
    hash = :sha256 |> :crypto.hash(spki) |> Base.encode16(case: :lower)
    if hash == pin, do: {:valid, pin}, else: {:fail, :gateway_pin_mismatch}
  end

  defp verify_pin(_cert, {:bad_cert, reason}, _pin), do: {:fail, reason}
  defp verify_pin(_cert, {:extension, _extension}, pin), do: {:unknown, pin}
  defp verify_pin(_cert, :valid, pin), do: {:valid, pin}
end
