defmodule Aiur.TicketDetail.MediaFile do
  @moduledoc """
  Serves one verified ticket-detail media claim. The roots are narrow and
  per-feature: the ticket's own workspace, the repository at an immutable
  commit (read through the authenticated GitHub resource store, never a raw
  redirect, so private repositories work), or a Command attachment through
  the existing Command media response.
  """

  import Plug.Conn

  alias Aiur.Commands.{HostApi, Scope}
  alias Aiur.GitHub.{Access, ResourceFetch}
  alias Aiur.PathSafety
  alias Aiur.TicketDetail.Facts
  alias AiurWeb.CommandMediaResponse

  @max_blob_bytes 25_000_000

  @doc """
  `seams` replaces the workspace lookup (`:workspace`) or the commit file read
  (`:blob`) in tests.
  """
  @spec serve(Plug.Conn.t(), String.t(), map(), keyword()) :: Plug.Conn.t()
  def serve(conn, identifier, %{"k" => "w", "p" => relative}, seams) when is_binary(relative) do
    root = Keyword.get(seams, :workspace, &Facts.workspace/1).(identifier)

    with true <- is_binary(root) and safe_relative?(relative),
         {:ok, %{candidate: canonical}} <- PathSafety.contained?(root, Path.join(root, relative)),
         true <- File.regular?(canonical) do
      conn |> media_headers(relative) |> send_file(200, canonical)
    else
      _missing -> not_found(conn)
    end
  end

  def serve(conn, _identifier, %{"k" => "g", "s" => sha, "p" => relative}, seams) when is_binary(sha) and is_binary(relative) do
    with true <- Regex.match?(~r/\A[0-9a-f]{40}\z/, sha) and safe_relative?(relative),
         {:ok, bytes} <- Keyword.get(seams, :blob, &blob/2).(sha, relative) do
      conn |> media_headers(relative) |> send_resp(200, bytes)
    else
      _missing -> not_found(conn)
    end
  end

  def serve(conn, identifier, %{"k" => "c", "d" => decision_id, "a" => attachment_id}, _seams) when is_binary(decision_id) and is_binary(attachment_id) do
    scope = Scope.for_tickets("ticket-detail", [identifier], DateTime.add(DateTime.utc_now(), 300, :second))
    CommandMediaResponse.respond(conn, HostApi.media(scope, decision_id, attachment_id))
  end

  def serve(conn, _identifier, _claim, _seams), do: not_found(conn)

  defp blob(sha, relative) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         key = Access.key_for_repo(:repository_media, "#{owner}/#{repo}", "#{sha}:#{relative}"),
         {:ok, encoded, _meta} <- ResourceFetch.need(key, fn _opts -> fetch_blob(owner, repo, sha, relative) end, freshness: :any, reason: "ticket detail media"),
         {:ok, bytes} <- Base.decode64(encoded) do
      {:ok, bytes}
    else
      _unavailable -> {:error, :unavailable}
    end
  end

  defp fetch_blob(owner, repo, sha, relative) do
    with {:ok, token} <- Access.require_token(),
         request = &Access.default_request_fun/1,
         base = "#{Access.base_url()}/repos/#{owner}/#{repo}",
         path = relative |> String.split("/") |> Enum.map_join("/", &URI.encode(&1, fn c -> URI.char_unreserved?(c) end)),
         {:ok, %{"sha" => blob_sha, "size" => size}} when size <= @max_blob_bytes <-
           Access.fetch_json_map(request, token, "#{base}/contents/#{path}?ref=#{sha}", caller: "ticket_detail_media"),
         {:ok, %{"content" => content}} <- Access.fetch_json_map(request, token, "#{base}/git/blobs/#{blob_sha}", caller: "ticket_detail_media") do
      # Kept as base64 text: the store holds JSON bodies only (small files are cached, large ones are re-read).
      {:ok, String.replace(content, ~r/\s/, "")}
    else
      {:error, _reason} = error -> error
      _too_large -> {:error, :too_large}
    end
  end

  defp safe_relative?(relative), do: Path.type(relative) == :relative and Enum.all?(String.split(relative, "/"), &(&1 not in ["", ".", ".."]))

  defp media_headers(conn, relative) do
    conn
    |> put_resp_header("x-content-type-options", "nosniff")
    |> put_resp_header("content-security-policy", "default-src 'none'; sandbox")
    # Host pages on another origin load these URLs in <img> and <video>.
    |> put_resp_header("cross-origin-resource-policy", "cross-origin")
    |> put_resp_header("cache-control", "private, max-age=60")
    |> put_resp_content_type(MIME.from_path(relative), nil)
  end

  defp not_found(conn) do
    conn
    |> put_resp_content_type("application/json")
    |> send_resp(404, Jason.encode!(%{error: %{code: "media_not_found", message: "Media not found"}}))
  end
end
