defmodule Aiur.Gateway.SnapshotTransport do
  @moduledoc "Conditional reads of a registered peer's local gateway snapshot."

  import Bitwise
  require Record

  Record.defrecordp(:certificate, :Certificate, Record.extract(:Certificate, from_lib: "public_key/include/public_key.hrl"))
  Record.defrecordp(:tbs, :TBSCertificate, Record.extract(:TBSCertificate, from_lib: "public_key/include/public_key.hrl"))

  @path "/api/v1/gateway/snapshot"
  @max_bytes 8 * 1024 * 1024

  # Connect and timeout failures mean the peer could not be reached. Anything else, such
  # as a bad URL or token, a TLS pin mismatch, a different gateway id or an invalid or
  # oversized payload, is `:error`: the peer may be reachable and needs a different fix.
  @unreachable ~w(econnrefused timeout closed nxdomain ehostunreach enetunreach econnreset econnaborted ehostdown enetdown)a

  # `timeout_ms` bounds connect and receive. Tests that pin the protocol pass a longer one, so a
  # starved test VM cannot turn a reachable stub into `:unreachable` (#8895).
  @spec fetch(map(), String.t() | nil, pos_integer()) :: {:ok, map(), String.t() | nil} | :not_modified | :refused | :unreachable | :error
  def fetch(entry, etag, timeout_ms \\ 2_500) do
    with {:ok, url} <- url(entry["url"]),
         true <- is_nil(entry["tls_pin_sha256"]) or String.starts_with?(url, "https://"),
         {:ok, token} <- token(entry),
         {:ok, options} <- options(entry, token, etag, timeout_ms),
         {:ok, response} <- Req.get(url <> @path, options) do
      decode(response, entry["gateway_id"])
    else
      {:error, %{reason: reason}} when reason in @unreachable -> :unreachable
      _ -> :error
    end
  end

  @doc "Sends an allowlisted control expression to a pinned gateway."
  @spec control(map(), String.t(), keyword()) :: :ok | {:error, term()}
  def control(entry, expression, opts \\ []) do
    timeout = Keyword.get(opts, :timeout_ms, 5_000)
    request = Keyword.get(opts, :request_fun, &Req.post/2)
    body = %{contract: "aiur.control.call", contract_version: 1, expression: expression, max_scope: "write", timeout_ms: timeout}

    with id when is_binary(id) and id != "" <- entry["gateway_id"],
         {:ok, url} <- url(entry["url"]),
         true <- is_nil(entry["tls_pin_sha256"]) or String.starts_with?(url, "https://"),
         {:ok, token} <- token(entry),
         {:ok, options} <- options(entry, token, nil, timeout),
         {:ok, response} <- request.(url <> "/api/v1/control", Keyword.put(options, :json, body)),
         :ok <- control_result(response, id) do
      :ok
    else
      {:error, reason} -> {:error, reason}
      _ -> {:error, :gateway_unavailable}
    end
  end

  defp control_result(%{status: 200, body: {_size, chunks}}, id) do
    case chunks |> Enum.reverse() |> IO.iodata_to_binary() |> Jason.decode() do
      {:ok, %{"contract" => "aiur.control.result", "contract_version" => 1, "gateway_id" => ^id, "output" => output}} when is_binary(output) ->
        cond do
          String.contains?(output, "__AIUR_REWORK_UNCERTAIN__") -> {:error, :delivery_uncertain}
          Regex.match?(~r/(?:\A|\n)__AIUR_CONTROL_EXIT__:0\s*\z/, output) -> :ok
          true -> {:error, :control_refused}
        end

      _ ->
        {:error, :control_refused}
    end
  end

  defp control_result(_response, _id), do: {:error, :control_refused}

  defp url(raw) when is_binary(raw) do
    with {:ok, %URI{host: host, path: path, userinfo: nil, query: nil, fragment: nil} = uri} when is_binary(host) and path in [nil, "", "/"] <- URI.new(raw),
         true <- uri.scheme == "https" or (uri.scheme == "http" and loopback?(host)) do
      {:ok, URI.to_string(%{uri | path: nil})}
    else
      _ -> :error
    end
  end

  defp url(_), do: :error

  defp loopback?(host) do
    String.downcase(host) == "localhost" or match?({:ok, {127, _, _, _}}, :inet.parse_ipv4_address(String.to_charlist(host))) or host == "::1"
  end

  defp token(entry) do
    value =
      case entry do
        %{"token_file" => ref} -> file_token(ref)
        %{"token_env" => "AIUR_TOKEN_" <> suffix = name} -> if Regex.match?(~r/\A[A-Za-z0-9_]+\z/, suffix), do: System.get_env(name)
        _ -> nil
      end

    if is_binary(value) and Regex.match?(~r/\A[A-Za-z0-9._~+\/=\-]+\z/, value), do: {:ok, value}, else: :error
  end

  defp file_token(ref) do
    with true <- String.starts_with?(ref, ["/", "~/"]),
         path <- Path.expand(ref),
         {:ok, %{type: :regular, mode: mode, size: size}} when (mode &&& 0o777) == 0o600 and size <= 4096 <- File.stat(path),
         {:ok, value} <- File.read(path) do
      String.trim_trailing(value, "\n")
    else
      _ -> nil
    end
  end

  defp options(entry, token, etag, timeout_ms) do
    headers = [{"authorization", "Bearer " <> token}]
    headers = if etag, do: [{"if-none-match", etag} | headers], else: headers

    with {:ok, tls} <- tls_options(entry["tls_pin_sha256"]) do
      {:ok, headers: headers, retry: false, redirect: false, raw: true, compressed: false, receive_timeout: timeout_ms, connect_options: [timeout: timeout_ms, transport_opts: tls], into: &collect/2}
    end
  end

  defp collect({:data, chunk}, {req, resp}) do
    {size, chunks} = if resp.body == "", do: {0, []}, else: resp.body
    size = size + byte_size(chunk)
    if size <= @max_bytes, do: {:cont, {req, %{resp | body: {size, [chunk | chunks]}}}}, else: {:halt, {req, %{resp | body: :too_large}}}
  end

  defp tls_options(nil), do: {:ok, []}

  defp tls_options(pin) do
    case Base.decode16(pin, case: :lower) do
      {:ok, <<_::256>> = hash} -> {:ok, verify_fun: {&verify_pin/3, hash}}
      _ -> :error
    end
  end

  defp verify_pin(cert, event, hash) when event in [:valid_peer, {:bad_cert, :selfsigned_peer}] do
    der = :public_key.pkix_encode(:OTPCertificate, cert, :otp)
    info = der |> :public_key.pkix_decode_cert(:plain) |> certificate(:tbsCertificate) |> tbs(:subjectPublicKeyInfo)
    if :crypto.hash(:sha256, :public_key.der_encode(:SubjectPublicKeyInfo, info)) == hash, do: {:valid, hash}, else: {:fail, :pin_mismatch}
  end

  defp verify_pin(_cert, {:bad_cert, reason}, _hash), do: {:fail, reason}
  defp verify_pin(_cert, {:extension, _}, hash), do: {:unknown, hash}
  defp verify_pin(_cert, :valid, hash), do: {:valid, hash}

  defp decode(%{status: 304}, _id), do: :not_modified
  defp decode(%{status: status}, _id) when status in [401, 403], do: :refused

  defp decode(%{status: 200, body: {_size, chunks}} = response, id) do
    with {:ok, %{"contract" => "aiur.gateway.snapshot", "version" => 1, "gateway_id" => actual, "projects" => projects} = body} when is_list(projects) <-
           chunks |> Enum.reverse() |> IO.iodata_to_binary() |> Jason.decode(),
         true <- is_binary(actual) and actual != "" and (is_nil(id) or id == actual),
         true <- (is_nil(body["gateway_label"]) or is_binary(body["gateway_label"])) and Enum.all?(projects, &valid_project?/1),
         true <- valid_commands?(body["commands"]) do
      tag = Enum.find(Req.Response.get_header(response, "etag"), &Regex.match?(~r/\A"[a-f0-9]{64}"\z/, &1))
      {:ok, body, tag}
    else
      _ -> :error
    end
  end

  defp decode(_response, _id), do: :error

  defp valid_project?(%{"repo" => repo, "tickets" => tickets} = project) when is_binary(repo) and is_list(tickets) do
    is_binary(project["observed_at"]) and Enum.all?(tickets, &valid_ticket?/1)
  end

  defp valid_project?(%{"repo" => repo, "freshness" => "unavailable"} = project), do: is_binary(repo) and is_nil(project["tickets"])
  defp valid_project?(_), do: false

  defp valid_ticket?(%{"identifier" => identifier, "ownership" => nil}), do: is_binary(identifier)

  defp valid_ticket?(%{"identifier" => identifier, "ownership" => %{"epoch" => epoch, "gateway_id" => id}}) do
    is_binary(identifier) and is_integer(epoch) and epoch > 0 and (is_binary(id) or is_nil(id))
  end

  defp valid_ticket?(_), do: false

  defp valid_commands?(nil), do: true
  defp valid_commands?(%{"entries" => entries}) when is_list(entries), do: Enum.all?(entries, &is_map/1)
  defp valid_commands?(_), do: false
end
