defmodule Aiur.Webhooks.RelayTransport do
  @moduledoc false

  import Bitwise

  alias Aiur.Gateway.Registry
  alias Aiur.Project.Context
  alias AiurWeb.GithubWebhook

  @typep result :: :ok | :retry | {:refused, :invalid_origin | :non_tailnet_host | :non_tailnet_address}

  @spec send_delivery(String.t(), Aiur.Webhooks.Relay.delivery()) :: result()
  @spec send_delivery(String.t(), Aiur.Webhooks.Relay.delivery(), (charlist(), :inet | :inet6 -> {:ok, [:inet.ip_address()]} | {:error, atom()})) :: result()
  def send_delivery(peer, delivery, resolve \\ &:inet.getaddrs/2) do
    with {:ok, %{instances: entries, last_error: nil}} <- Registry.get(),
         %{"url" => url, "gateway_id" => gateway_id} = entry <- entries[peer],
         true <- is_binary(gateway_id),
         {:ok, origin, address} <- approved_origin(url, resolve),
         token when is_binary(token) <- token(entry),
         true <- Regex.match?(~r/\A[A-Za-z0-9._~+\/=\-]+\z/, token) do
      send_request(origin, address, gateway_id, entry["tls_pin_sha256"], token, delivery)
    else
      {:refused, _reason} = refusal -> refusal
      _unavailable -> :retry
    end
  end

  defp send_request(origin, address, gateway_id, pin, token, delivery) do
    authority = origin |> Map.put(:path, nil) |> URI.to_string() |> String.replace_prefix("https://", "")

    headers = [
      {"authorization", "Bearer " <> token},
      {"host", authority},
      {"x-aiur-gateway-id", gateway_id},
      {"x-aiur-received-at", Integer.to_string(delivery.received_at)}
      | delivery.headers
    ]

    host = if address, do: address |> :inet.ntoa() |> List.to_string(), else: origin.host
    url = URI.to_string(%{origin | host: host, path: GithubWebhook.relay_path()})
    connect_options = Keyword.put(tls_options(pin), :hostname, origin.host)

    case Req.post(url, body: delivery.body, headers: headers, redirect: false, retry: false, receive_timeout: 6_000, connect_options: connect_options, inet6: String.contains?(host, ":")) do
      {:ok, %{status: 202, body: %{"status" => "accepted", "gateway_id" => ^gateway_id}}} -> :ok
      _no_ack -> :retry
    end
  end

  defp approved_origin(url, resolve) do
    case URI.new(url) do
      {:ok, %URI{scheme: "https", host: host, userinfo: nil, query: nil, fragment: nil, path: path} = uri}
      when is_binary(host) and host != "" and path in [nil, "", "/"] ->
        case approved_address(String.downcase(host), resolve) do
          {:ok, address} -> {:ok, uri, address}
          refusal -> refusal
        end

      _invalid ->
        {:refused, :invalid_origin}
    end
  end

  defp approved_address(host, resolve) do
    chars = String.to_charlist(host)

    if host in allowed_hosts() do
      {:ok, nil}
    else
      case :inet.parse_strict_address(chars) do
        {:ok, address} -> check_addresses([address])
        {:error, _reason} -> resolve_tailnet_host(host, chars, resolve)
      end
    end
  end

  defp resolve_tailnet_host(host, chars, resolve) do
    if String.ends_with?(host, ".ts.net") do
      with {:ok, ipv4} <- resolve_family(resolve, chars, :inet),
           {:ok, ipv6} <- resolve_family(resolve, chars, :inet6) do
        check_addresses(ipv4 ++ ipv6)
      end
    else
      {:refused, :non_tailnet_host}
    end
  end

  defp resolve_family(resolve, host, family) do
    case resolve.(host, family) do
      {:ok, addresses} -> {:ok, addresses}
      {:error, :nxdomain} -> {:ok, []}
      {:error, _reason} -> :retry
    end
  end

  defp check_addresses([]), do: :retry

  defp check_addresses([first | _] = addresses) do
    if Enum.all?(addresses, &tailnet_address?/1), do: {:ok, first}, else: {:refused, :non_tailnet_address}
  end

  defp tailnet_address?({100, second, _, _}) when second in 64..127, do: true
  defp tailnet_address?({0xFD7A, 0x115C, 0xA1E0, _, _, _, _, _}), do: true
  defp tailnet_address?(_address), do: false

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
