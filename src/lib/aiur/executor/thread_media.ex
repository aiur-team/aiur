defmodule Aiur.Executor.ThreadMedia do
  @moduledoc """
  Validates and stores short-lived uploads for the operator↔Executor thread.

  Uploads live below the configured workspace root so `Aiur.Commands.Media`
  can apply its existing safe-root checks when the file is served. The random
  upload id is only an upload handle; reads use the validated media attachment
  id from the Commands.Media contract.
  """

  alias Aiur.Commands.Media
  alias Aiur.{Config, DecisionValidation, PathSafety}

  @max_attachments 8
  @upload_prefix "upl_"
  @attachment_marker ~r/\n?<!--aiur-thread-media:([A-Za-z0-9_-]+)-->\n?/u

  @spec upload(Plug.Upload.t() | map(), keyword()) :: {:ok, map()} | {:error, term()}
  def upload(%{path: source, content_type: mime_type, filename: filename}, opts) do
    with {:ok, kind} <- kind(mime_type),
         {:ok, size} <- file_size(source, kind),
         {:ok, name} <- safe_name(filename),
         {:ok, root} <- root(opts),
         :ok <- File.mkdir_p(root),
         {:ok, input} <- File.open(source, [:read, :binary]) do
      id = @upload_prefix <> Base.url_encode64(:crypto.strong_rand_bytes(18), padding: false)
      path = Path.join(root, id <> ".bin")
      metadata = %{upload_id: id, name: name, kind: Atom.to_string(kind), mime_type: mime_type, byte_size: size, path: path}

      result =
        with {:ok, output} <- File.open(path, [:write, :binary, :exclusive]),
             {:ok, copied} <- File.copy(input, output),
             :ok <- File.close(output),
             true <- copied == size,
             :ok <- File.chmod(path, 0o600),
             :ok <- write_metadata(path, metadata) do
          :ok
        else
          _error -> {:error, :upload_failed}
        end

      File.close(input)

      if result == :ok do
        {:ok, Map.drop(metadata, [:path])}
      else
        File.rm(path)
        File.rm(path <> ".json")
        result
      end
    else
      {:error, _reason} = error -> error
    end
  end

  def upload(_upload, _opts), do: {:error, :invalid_upload}

  @doc "Copies one supported local media file into the safe thread attachment store."
  @spec import_path(Path.t(), keyword()) :: {:ok, map()} | {:error, atom()}
  def import_path(path, opts \\ [])

  def import_path(path, opts) when is_binary(path) do
    expanded = Path.expand(path)

    with {:ok, mime_type} <- mime_from_extension(Path.extname(expanded)),
         true <- File.regular?(expanded) || {:error, :invalid_upload} do
      upload(%{path: expanded, filename: Path.basename(expanded), content_type: mime_type}, opts)
    else
      {:error, _reason} = error -> error
      false -> {:error, :invalid_upload}
    end
  end

  def import_path(_path, _opts), do: {:error, :invalid_upload}

  @spec prepare([map()], keyword()) :: {:ok, %{body: String.t(), attachments: [map()]}} | {:error, atom()}
  def prepare(attachments, opts \\ [])

  def prepare([], _opts), do: {:ok, %{body: "", attachments: []}}

  def prepare(attachments, opts) when is_list(attachments) and length(attachments) <= @max_attachments do
    root_result = root(opts)

    Enum.reduce_while(attachments, {:ok, [], []}, fn attachment, {:ok, paths, media} ->
      case resolve_upload(attachment, root_result, opts) do
        {:ok, path, item} -> {:cont, {:ok, [path | paths], [item | media]}}
        {:error, reason} -> {:halt, {:error, reason}}
      end
    end)
    |> case do
      {:ok, [], []} ->
        {:ok, %{body: "", attachments: []}}

      {:ok, paths, media} ->
        paths = Enum.reverse(paths)
        media = Enum.reverse(media)
        ids = Enum.map(media, & &1.attachment_id)
        body = "\n\nAttachments (open these local files):\n" <> Enum.map_join(paths, "\n", &"- #{&1}") <> "\n" <> Enum.map_join(ids, "", &"<!--aiur-thread-media:#{&1}-->\n")
        {:ok, %{body: body, attachments: Media.public(media)}}

      error ->
        error
    end
  end

  def prepare(attachments, _opts) when is_list(attachments), do: {:error, :too_many_attachments}
  def prepare(_attachments, _opts), do: {:error, :invalid_attachments}

  @doc "Returns a local path for a previously uploaded attachment, validating its root and metadata."
  @spec local_path(map(), keyword()) :: {:ok, String.t()} | {:error, atom()}
  def local_path(attachment, opts \\ []) do
    case resolve_upload(attachment, root(opts), opts) do
      {:ok, path, _item} -> {:ok, path}
      error -> error
    end
  end

  @doc "Finds one uploaded file by its opaque Commands.Media attachment id."
  @spec find(String.t(), keyword()) :: {:ok, Media.item()} | :error
  def find(attachment_id, opts \\ [])

  def find(attachment_id, opts) when is_binary(attachment_id) do
    with {:ok, root} <- root(opts),
         {:ok, entries} <- File.ls(root) do
      Enum.find_value(entries, :error, &lookup_attachment(&1, attachment_id, root, opts))
    else
      _unavailable -> :error
    end
  end

  def find(_attachment_id, _opts), do: :error

  defp lookup_attachment(entry, attachment_id, root, opts) do
    path = Path.join(root, entry)

    with true <- String.ends_with?(entry, ".json"),
         {:ok, metadata} <- read_metadata(path, root),
         {:ok, %{attachment_id: ^attachment_id} = item} <- media_item(metadata, with_safe_root(opts, root)) do
      {:ok, item}
    else
      _not_found -> nil
    end
  end

  @doc "Removes private attachment markers from the rendered message body."
  @spec strip_markers(String.t()) :: {String.t(), [String.t()]}
  def strip_markers(body) when is_binary(body) do
    ids = Regex.scan(@attachment_marker, body, capture: :all_but_first) |> List.flatten()

    clean =
      Regex.replace(@attachment_marker, body, "")
      |> String.split("\n\nAttachments (open these local files):\n", parts: 2)
      |> hd()
      |> String.trim_trailing()

    {clean, ids}
  end

  def strip_markers(body), do: {body, []}

  defp resolve_upload(%{"upload_id" => id} = attachment, {:ok, root}, opts) when is_binary(id) do
    with true <- Regex.match?(~r/\Aupl_[A-Za-z0-9_-]{24}\z/, id),
         {:ok, metadata} <- read_metadata(Path.join(root, id <> ".bin.json"), root),
         metadata <- Map.put(metadata, :alt_text, attachment["alt_text"]) |> Map.put(:caption, attachment["caption"]),
         {:ok, item} <- media_item(metadata, with_safe_root(opts, root)) do
      {:ok, metadata.path, item}
    else
      _invalid -> {:error, :attachment_unknown}
    end
  end

  defp resolve_upload(_attachment, {:error, _reason}, _opts), do: {:error, :upload_storage_unavailable}
  defp resolve_upload(_attachment, _root, _opts), do: {:error, :invalid_attachments}

  defp with_safe_root(opts, root) do
    roots = Keyword.get(opts, :safe_roots, DecisionValidation.safe_roots())
    Keyword.put(opts, :safe_roots, Enum.uniq([root | roots]))
  end

  defp media_item(metadata, opts) do
    roots = Keyword.get(opts, :safe_roots, DecisionValidation.safe_roots())
    safe_roots = Enum.uniq([Path.dirname(metadata.path) | roots])

    Media.normalize(
      [%{kind: metadata.kind, mime_type: metadata.mime_type, locator: metadata.path, byte_size: metadata.byte_size, alt_text: metadata[:alt_text] || metadata.name, caption: metadata[:caption]}],
      safe_roots
    )
    |> case do
      {:ok, [item]} -> {:ok, item}
      {:error, _reason} -> {:error, :invalid_attachments}
    end
  end

  defp read_metadata(path, root) do
    with {:ok, %{candidate: canonical}} <- PathSafety.contained?(root, path),
         {:ok, bytes} <- File.read(canonical),
         {:ok, metadata} <- Jason.decode(bytes),
         data_path when is_binary(data_path) <- metadata["path"],
         {:ok, %{candidate: canonical_data}} <- PathSafety.contained?(root, data_path),
         {:ok, _bytes} <- File.read(canonical_data) do
      {:ok,
       %{
         upload_id: metadata["upload_id"],
         name: metadata["name"],
         kind: String.to_existing_atom(metadata["kind"]),
         mime_type: metadata["mime_type"],
         byte_size: metadata["byte_size"],
         path: canonical_data
       }}
    else
      _invalid -> {:error, :invalid_metadata}
    end
  rescue
    ArgumentError -> {:error, :invalid_metadata}
  end

  defp write_metadata(path, metadata) do
    result = File.write(path <> ".json", Jason.encode!(metadata), [:binary, :exclusive])
    if result == :ok, do: File.chmod(path <> ".json", 0o600), else: result
  end

  defp root(opts) do
    configured = Keyword.get(opts, :root, Path.join(Config.workspace_root(), ".aiur/executor-thread-media"))

    case PathSafety.canonicalize(Path.expand(configured)) do
      {:ok, canonical} ->
        {:ok, canonical}

      _invalid ->
        {:error, :upload_storage_unavailable}
    end
  rescue
    _error -> {:error, :upload_storage_unavailable}
  end

  defp kind(mime_type) when is_binary(mime_type) do
    case Enum.find([:image, :audio, :video], fn kind -> mime_type in Media.mime_types(kind) end) do
      nil -> {:error, :unsupported_attachment_type}
      kind -> {:ok, kind}
    end
  end

  defp kind(_mime_type), do: {:error, :unsupported_attachment_type}

  defp mime_from_extension(extension) do
    case String.downcase(extension) do
      ext when ext in [".png", ".jpg", ".jpeg", ".webp", ".avif"] -> {:ok, image_mime(ext)}
      ".gif" -> {:error, :unsupported_attachment_type}
      ext when ext in [".mp3", ".m4a", ".aac", ".ogg", ".wav"] -> {:ok, audio_mime(ext)}
      ext when ext in [".webm", ".mp4", ".mov"] -> {:ok, video_mime(ext)}
      _ -> {:error, :unsupported_attachment_type}
    end
  end

  defp image_mime(".png"), do: "image/png"
  defp image_mime(ext) when ext in [".jpg", ".jpeg"], do: "image/jpeg"
  defp image_mime(".webp"), do: "image/webp"
  defp image_mime(".avif"), do: "image/avif"
  defp audio_mime(".mp3"), do: "audio/mpeg"
  defp audio_mime(".m4a"), do: "audio/mp4"
  defp audio_mime(".aac"), do: "audio/aac"
  defp audio_mime(".ogg"), do: "audio/ogg"
  defp audio_mime(".wav"), do: "audio/wav"
  defp video_mime(".webm"), do: "video/webm"
  defp video_mime(".mp4"), do: "video/mp4"
  defp video_mime(".mov"), do: "video/quicktime"

  defp file_size(path, kind) do
    case File.stat(path) do
      {:ok, %{size: size, type: :regular}} ->
        if size > 0 and size <= Media.max_bytes(kind), do: {:ok, size}, else: {:error, :attachment_too_large}

      {:ok, _other} ->
        {:error, :invalid_upload}

      {:error, _reason} ->
        {:error, :invalid_upload}
    end
  end

  defp safe_name(name) when is_binary(name) do
    name = name |> Path.basename() |> String.replace(~r/[^A-Za-z0-9._ -]/u, "_") |> String.slice(0, 120)
    if name == "" or name in [".", ".."], do: {:error, :invalid_upload}, else: {:ok, name}
  end

  defp safe_name(_name), do: {:error, :invalid_upload}
end
