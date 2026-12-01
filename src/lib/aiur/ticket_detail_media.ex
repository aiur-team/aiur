defmodule Aiur.TicketDetailMedia do
  @moduledoc "Bounded, signed media projection for one ticket's creator Commands."

  alias Aiur.Commands.{HostApi, Media}
  alias Aiur.GitHub.PullRequests
  alias Aiur.PathSafety
  alias Aiur.Workspace.Layout

  @ttl_seconds 1_800

  @spec verify_url(String.t(), String.t(), String.t(), String.t(), keyword()) :: :ok | {:error, :forbidden}
  def verify_url(identifier, media_id, exp, signature, opts \\ []) do
    with {:ok, secret} <- secret(opts),
         {:ok, expires} <- parse_expiry(exp),
         :ok <- valid_signature(identifier, media_id, expires, signature, secret, opts) do
      :ok
    else
      _invalid -> {:error, :forbidden}
    end
  end

  @spec list(String.t(), String.t(), keyword()) :: [map()]
  def list(identifier, secret, opts \\ []) do
    scope = ticket_scope(identifier)

    case HostApi.list(scope, %{"limit" => "100"}, opts) do
      {:ok, %{"commands" => commands}} -> commands |> Enum.flat_map(&command_media(&1, identifier, secret))
      _unavailable -> []
    end
  end

  @spec merge_media(String.t(), [map()], String.t(), keyword()) :: [map()]
  def merge_media(identifier, merges, secret, opts \\ []) do
    merges
    |> Enum.flat_map(fn merge -> merge_files(identifier, merge, secret, opts) end)
  end

  @spec resolve(String.t(), String.t(), String.t(), String.t(), keyword()) :: {:ok, Aiur.Commands.Media.item()} | {:error, atom()}
  def resolve(identifier, media_id, exp, signature, opts \\ []) do
    with :ok <- verify_url(identifier, media_id, exp, signature, opts),
         {:ok, claims} <- decode_media_id(media_id),
         {:ok, item} <- resolve_claim(identifier, claims, opts) do
      {:ok, item}
    else
      _invalid -> {:error, :forbidden}
    end
  end

  defp command_media(%{"decision_id" => decision_id, "media" => media}, identifier, secret) when is_list(media) do
    scope = ticket_scope(identifier)

    Enum.flat_map(media, fn item ->
      with %{"attachment_id" => attachment_id} when is_binary(attachment_id) <- item,
           {:ok, resolved} <- HostApi.media(scope, decision_id, attachment_id),
           true <- local_or_public_url?(resolved, identifier) do
        signed_item(item, decision_id, identifier, secret)
      else
        _excluded -> []
      end
    end)
  end

  defp command_media(_command, _identifier, _secret), do: []

  defp merge_files(identifier, %{merge_commit_sha: sha, number: number} = merge, secret, _opts)
       when is_binary(sha) and is_integer(number) do
    case PullRequests.fetch_pull_request_changed_paths(number) do
      {:ok, changed_paths} -> Enum.flat_map(changed_paths, &merge_file(identifier, number, sha, merge, &1, secret))
      {:error, _unavailable} -> []
    end
  end

  defp merge_files(_identifier, _merge, _secret, _opts), do: []

  defp merge_file(identifier, number, sha, merge, path, secret) do
    case local_merge_file(identifier, number, sha, path, secret) do
      nil -> List.wrap(github_merge_file(identifier, number, sha, Map.get(merge, :repository), path, secret))
      item -> [item]
    end
  end

  defp local_merge_file(identifier, number, sha, path, secret) when is_binary(path) do
    with {:ok, workspace} <- Layout.workspace_path_for_issue(identifier, nil),
         true <- File.dir?(workspace),
         absolute <- Path.expand(path, workspace),
         {:ok, %{candidate: canonical}} <- PathSafety.contained?(workspace, absolute),
         true <- File.regular?(canonical),
         {:ok, mime} <- mime_for(canonical) do
      local_file(identifier, number, sha, canonical, mime, secret)
    else
      _excluded -> nil
    end
  rescue
    _error -> nil
  end

  defp local_merge_file(_identifier, _number, _sha, _path, _secret), do: nil

  defp github_merge_file(identifier, number, sha, repository, path, secret)
       when is_binary(repository) and is_binary(path) do
    with [owner, repo] <- String.split(repository, "/"),
         true <- Regex.match?(~r/\\A[A-Za-z0-9_.-]+\\z/, owner),
         true <- Regex.match?(~r/\\A[A-Za-z0-9_.-]+\\z/, repo),
         true <- safe_relative_path?(path),
         {:ok, mime} <- mime_for(path) do
      raw = "https://raw.githubusercontent.com/#{owner}/#{repo}/#{sha}/#{URI.encode(path, &URI.char_unreserved?/1)}"
      media_id = encode_media_id(%{"kind" => "merge_url", "url" => raw, "mime" => mime})
      exp = DateTime.to_unix(DateTime.add(now([]), @ttl_seconds, :second))

      %{
        "id" => media_id,
        "kind" => render_kind_from_mime(mime),
        "mime" => mime,
        "bytes" => nil,
        "source" => "merge_commit",
        "round" => number,
        "caption" => Path.basename(path),
        "url" => url(identifier, media_id, exp, sign(identifier, media_id, exp, secret)),
        "expires_at" => DateTime.to_iso8601(DateTime.from_unix!(exp))
      }
    else
      _unsafe -> nil
    end
  end

  defp github_merge_file(_identifier, _number, _sha, _repository, _path, _secret), do: nil

  defp safe_relative_path?(path) do
    Path.type(path) == :relative and Enum.all?(Path.split(path), &(&1 not in ["..", "."])) and
      not String.contains?(path, "\\")
  end

  defp render_kind_from_mime(mime) do
    cond do
      String.starts_with?(mime, "image/") -> "image"
      String.starts_with?(mime, "video/") -> "video"
      true -> "audio"
    end
  end

  defp local_file(identifier, number, sha, path, mime, secret) do
    media_id = encode_media_id(%{"kind" => "merge_path", "path" => path, "sha" => sha, "mime" => mime})
    exp = DateTime.to_unix(DateTime.add(DateTime.utc_now(), @ttl_seconds, :second))

    %{
      "id" => media_id,
      "kind" => if(String.starts_with?(mime, "image/"), do: "image", else: if(String.starts_with?(mime, "video/"), do: "video", else: "audio")),
      "mime" => mime,
      "bytes" => File.stat!(path).size,
      "source" => "merge_commit",
      "round" => number,
      "caption" => Path.basename(path),
      "url" => url(identifier, media_id, exp, sign(identifier, media_id, exp, secret)),
      "expires_at" => DateTime.to_iso8601(DateTime.from_unix!(exp))
    }
  end

  defp mime_for(path) do
    case Path.extname(path) |> String.downcase() do
      ext when ext in [".png", ".jpg", ".jpeg", ".webp", ".gif"] -> {:ok, "image/" <> String.trim_leading(ext, ".")}
      ext when ext in [".mp4", ".webm", ".mov"] -> {:ok, "video/" <> String.trim_leading(ext, ".")}
      ext when ext in [".mp3", ".wav", ".ogg", ".m4a"] -> {:ok, "audio/" <> String.trim_leading(ext, ".")}
      _unknown -> :error
    end
  end

  defp signed_item(%{"attachment_id" => attachment_id, "kind" => kind} = item, decision_id, identifier, secret)
       when is_binary(attachment_id) and is_binary(decision_id) do
    media_id = encode_media_id(decision_id, attachment_id)
    exp = DateTime.to_unix(DateTime.add(now([]), @ttl_seconds, :second))
    signature = sign(identifier, media_id, exp, secret)

    [
      %{
        "id" => media_id,
        "kind" => render_kind(kind),
        "mime" => item["mime_type"],
        "bytes" => item["byte_size"],
        "source" => "command",
        "caption" => item["caption"] || item["alt_text"],
        "url" => url(identifier, media_id, exp, signature),
        "expires_at" => DateTime.to_iso8601(DateTime.from_unix!(exp))
      }
    ]
  end

  defp signed_item(_item, _decision_id, _identifier, _secret), do: []
  defp render_kind("animated_image"), do: "image"
  defp render_kind(kind), do: kind

  defp local_or_public_url?(item, identifier) do
    case Media.fetch_field(item, :locator) do
      %{kind: :url} -> true
      %{kind: :path, value: path} when is_binary(path) -> contained_in_ticket_roots?(path, identifier)
      %{"kind" => "url"} -> true
      %{"kind" => "path", "value" => path} when is_binary(path) -> contained_in_ticket_roots?(path, identifier)
      _invalid -> false
    end
  end

  defp contained_in_ticket_roots?(path, identifier) do
    roots = [workspace_root(identifier), repository_root()]
    Enum.any?(roots, fn root -> match?({:ok, _}, PathSafety.contained?(root, path)) end)
  rescue
    _error -> false
  end

  defp workspace_root(identifier) do
    case Layout.workspace_path_for_issue(identifier, nil) do
      {:ok, path} -> path
      _error -> ""
    end
  end

  defp repository_root, do: File.cwd!()

  defp encode_media_id(claims) when is_map(claims), do: Jason.encode!(claims) |> Base.url_encode64(padding: false)
  defp encode_media_id(decision_id, attachment_id), do: encode_media_id(%{"decision_id" => decision_id, "attachment_id" => attachment_id})

  defp decode_media_id(media_id) do
    with {:ok, decoded} <- Base.url_decode64(media_id, padding: false),
         {:ok, claims} when is_map(claims) <- Jason.decode(decoded) do
      {:ok, claims}
    else
      _invalid -> {:error, :forbidden}
    end
  end

  defp resolve_claim(_identifier, %{"kind" => "merge_url", "url" => url, "mime" => mime}, _opts)
       when is_binary(url) and is_binary(mime) do
    case URI.parse(url) do
      %URI{scheme: "https", host: "raw.githubusercontent.com", path: path} when is_binary(path) ->
        {:ok, %{locator: %{kind: :url, value: url}, mime_type: mime}}

      _invalid ->
        {:error, :forbidden}
    end
  end

  defp resolve_claim(_identifier, %{"kind" => "merge_path", "path" => path, "sha" => sha, "mime" => mime}, _opts)
       when is_binary(path) and is_binary(sha) and is_binary(mime) do
    with true <- String.match?(sha, ~r/\\A[0-9a-fA-F]{40}\\z/),
         {:ok, canonical} <- contained_in_repo(path),
         true <- File.regular?(canonical) do
      {:ok, %{locator: %{kind: :path, value: canonical}, mime_type: mime}}
    else
      _unsafe -> {:error, :forbidden}
    end
  end

  defp resolve_claim(identifier, %{"decision_id" => decision_id, "attachment_id" => attachment_id}, opts)
       when is_binary(decision_id) and is_binary(attachment_id),
       do: HostApi.media(ticket_scope(identifier), decision_id, attachment_id, opts)

  defp resolve_claim(_identifier, _claims, _opts), do: {:error, :forbidden}

  defp contained_in_repo(path) do
    Enum.find_value([File.cwd!()], {:error, :outside_root}, fn root ->
      case PathSafety.contained?(root, path) do
        {:ok, %{candidate: canonical}} -> {:ok, canonical}
        _outside -> nil
      end
    end)
  end

  defp valid_signature(identifier, media_id, exp, signature, secret, opts) do
    current = DateTime.to_unix(now(opts))
    expected = sign(identifier, media_id, exp, secret)
    if exp > current and exp <= current + 3_600 and Plug.Crypto.secure_compare(expected, signature), do: :ok, else: {:error, :forbidden}
  end

  defp sign(identifier, media_id, exp, secret), do: :crypto.mac(:hmac, :sha256, secret <> ":ticket-media", "#{identifier}\n#{media_id}\n#{exp}") |> Base.url_encode64(padding: false)
  defp url(identifier, media_id, exp, signature), do: "/api/v1/tickets/#{identifier}/media/#{URI.encode(media_id, &URI.char_unreserved?/1)}?exp=#{exp}&sig=#{signature}"

  defp parse_expiry(value) when is_binary(value) do
    case Integer.parse(value) do
      {n, ""} when n > 0 -> {:ok, n}
      _ -> {:error, :forbidden}
    end
  end

  defp parse_expiry(_value), do: {:error, :forbidden}

  defp secret(opts) do
    case Keyword.get(opts, :secret) do
      value when is_binary(value) and byte_size(value) >= 32 -> {:ok, value <> ":aiur-ticket-detail"}
      _ -> {:error, :forbidden}
    end
  end

  defp ticket_scope(identifier),
    do: %{
      subject: "ticket-detail",
      tickets: [identifier],
      ticket_set: MapSet.new([String.downcase(identifier)]),
      labels: [],
      label_set: MapSet.new(),
      build_order: nil,
      expires_at: DateTime.add(now([]), @ttl_seconds, :second)
    }

  defp now(opts), do: Keyword.get(opts, :now, DateTime.utc_now())
end
