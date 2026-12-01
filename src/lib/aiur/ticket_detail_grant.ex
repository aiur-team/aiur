defmodule Aiur.TicketDetailGrant do
  @moduledoc "Short-lived grants for reading one repository or an explicit ticket set."

  @prefix "tdg1"
  @max_tickets 500
  @max_ttl 86_400

  @spec mint(String.t(), map(), keyword()) :: {:ok, %{token: String.t(), expires_at: DateTime.t()}} | {:error, atom()}
  def mint(subject, scope, opts \\ [])

  def mint(subject, scope, opts) when is_binary(subject) and is_map(scope) do
    with {:ok, secret} <- secret(opts),
         {:ok, principal} <- safe_subject(subject),
         {:ok, normalized} <- normalize_scope(scope),
         {:ok, ttl} <- ttl(Keyword.get(opts, :ttl_s, 900)) do
      expires = DateTime.add(now(opts), ttl, :second)
      payload = %{"sub" => principal, "scope" => normalized, "exp" => DateTime.to_unix(expires)}
      body = Jason.encode!(payload) |> Base.url_encode64(padding: false)
      {:ok, %{token: Enum.join([@prefix, body, sign(body, secret)], "."), expires_at: expires}}
    end
  end

  def mint(_subject, _scope, _opts), do: {:error, :invalid_grant}

  @spec verify(term(), keyword()) :: {:ok, map()} | {:error, atom()}
  def verify(token, opts \\ [])

  def verify(token, opts) when is_binary(token) do
    with {:ok, secret} <- secret(opts),
         [@prefix, body, signature] <- String.split(token, "."),
         true <- Plug.Crypto.secure_compare(sign(body, secret), signature),
         {:ok, encoded} <- Base.url_decode64(body, padding: false),
         {:ok, payload} <- Jason.decode(encoded),
         {:ok, scope} <- normalize_scope(payload["scope"]),
         exp when is_integer(exp) <- payload["exp"],
         false <- exp <= DateTime.to_unix(now(opts)) do
      {:ok, %{subject: payload["sub"], scope: scope, expires_at: DateTime.from_unix!(exp)}}
    else
      true -> {:error, :expired}
      _invalid -> {:error, :invalid_grant}
    end
  end

  def verify(_token, _opts), do: {:error, :invalid_grant}

  defp normalize_scope(%{"repo" => repo} = scope) when is_binary(repo) and map_size(scope) == 1 do
    if valid_repo?(repo), do: {:ok, %{"repo" => String.downcase(repo)}}, else: {:error, :invalid_grant}
  end

  defp normalize_scope(%{"tickets" => tickets} = scope) when is_list(tickets) and map_size(scope) == 1 and length(tickets) in 1..@max_tickets do
    normalized = tickets |> Enum.map(&ticket/1) |> Enum.reject(&is_nil/1) |> Enum.uniq()
    if length(normalized) == length(tickets), do: {:ok, %{"tickets" => normalized}}, else: {:error, :invalid_grant}
  end

  defp normalize_scope(_scope), do: {:error, :invalid_grant}
  defp ticket(value) when is_integer(value) and value > 0, do: Integer.to_string(value)
  defp ticket(value) when is_binary(value), do: if(Regex.match?(~r/\A[1-9][0-9]{0,9}\z/, value), do: value)
  defp ticket(_value), do: nil
  defp valid_repo?(repo), do: Regex.match?(~r/\A[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\z/, repo) and byte_size(repo) <= 200

  defp safe_subject(subject),
    do: if(String.trim(subject) == subject and byte_size(subject) in 1..200 and not String.contains?(subject, ["\n", "\r"]), do: {:ok, subject}, else: {:error, :invalid_grant})

  defp ttl(value) when is_integer(value) and value in 1..@max_ttl, do: {:ok, value}
  defp ttl(_value), do: {:error, :invalid_grant}

  defp secret(opts) do
    case Keyword.get(opts, :secret) do
      secret when is_binary(secret) and byte_size(secret) >= 32 -> {:ok, secret <> ":aiur-ticket-detail"}
      _ -> {:error, :invalid_grant}
    end
  end

  defp now(opts), do: Keyword.get(opts, :now, DateTime.utc_now())
  defp sign(body, secret), do: :crypto.mac(:hmac, :sha256, secret, body) |> Base.url_encode64(padding: false)
end
