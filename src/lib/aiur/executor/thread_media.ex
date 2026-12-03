defmodule Aiur.Executor.ThreadMedia do
  @moduledoc "Integrates Executor thread messages with the TypeScript media store and Commands.Media contract."

  alias Aiur.Commands.Media
  alias Aiur.{Config, DecisionValidation, PathSafety}
  alias Aiur.Workspace.WipPreservation.Command

  @source_path "priv/executor_thread/media.cts"
  @max_attachments 8
  @command_timeout_ms 15_000
  @attachment_marker ~r/\n?<!--aiur-thread-media:([A-Za-z0-9_-]+)-->\n?/u

  @spec upload(Plug.Upload.t() | map(), keyword()) :: {:ok, map()} | {:error, term()}
  def upload(%{path: source, content_type: mime_type, filename: filename}, opts) do
    with {:ok, result} <- invoke("upload", %{source: source, mime_type: mime_type, filename: filename}, opts) do
      {:ok, atom_keys(result)}
    end
  end

  def upload(_upload, _opts), do: {:error, :invalid_upload}

  @doc "Copies one supported local file into the safe thread attachment store."
  @spec import_path(Path.t(), keyword()) :: {:ok, map()} | {:error, atom()}
  def import_path(path, opts \\ [])

  def import_path(path, opts) when is_binary(path) do
    with {:ok, result} <- invoke("import", %{source: Path.expand(path)}, opts), do: {:ok, atom_keys(result)}
  end

  def import_path(_path, _opts), do: {:error, :invalid_upload}

  @spec prepare([map()], keyword()) :: {:ok, %{body: String.t(), attachments: [map()]}} | {:error, atom()}
  def prepare(attachments, opts \\ [])
  def prepare(attachments, _opts) when is_list(attachments) and length(attachments) > @max_attachments, do: {:error, :too_many_attachments}

  def prepare(attachments, opts) when is_list(attachments) do
    with {:ok, result} <- invoke("prepare", %{attachments: attachments}, opts),
         {:ok, media} <- normalize_all(result["items"], opts) do
      {:ok, %{body: result["body"], attachments: Media.public(media)}}
    end
  end

  def prepare(_attachments, _opts), do: {:error, :invalid_attachments}

  @doc "Returns a path for one previously uploaded attachment after root validation."
  @spec local_path(map(), keyword()) :: {:ok, String.t()} | {:error, atom()}
  def local_path(attachment, opts \\ []) do
    with {:ok, result} <- invoke("resolve", %{attachment: attachment}, opts), do: {:ok, result["path"]}
  end

  @doc "Finds an item using its opaque Commands.Media attachment id."
  @spec find(String.t(), keyword()) :: {:ok, Media.item()} | :error
  def find(attachment_id, opts \\ [])

  def find(attachment_id, opts) when is_binary(attachment_id) do
    with {:ok, item} <- invoke("find", %{attachment_id: attachment_id}, opts),
         {:ok, [media]} <- normalize_all([item], opts) do
      {:ok, media}
    else
      _unavailable -> :error
    end
  end

  def find(_attachment_id, _opts), do: :error

  @doc "Finds multiple items with one bounded media-store invocation."
  @spec find_many([String.t()], keyword()) :: [{String.t(), Media.item()}]
  def find_many(attachment_ids, opts \\ [])

  def find_many([], _opts), do: []

  def find_many(attachment_ids, opts) when is_list(attachment_ids) do
    case invoke("find_many", %{attachment_ids: attachment_ids}, opts) do
      {:ok, result} -> normalize_found(attachment_ids, result, opts)
      _unavailable -> []
    end
  end

  defp normalize_found(attachment_ids, result, opts) do
    available = attachment_ids |> Enum.zip(result) |> Enum.reject(fn {_id, item} -> is_nil(item) end)
    item_ids = Enum.map(available, fn {id, _item} -> id end)
    items = Enum.map(available, fn {_id, item} -> item end)

    case normalize_all(items, opts) do
      {:ok, normalized} -> Enum.zip(item_ids, normalized)
      _unavailable -> []
    end
  end

  @doc "Removes private attachment markers from a message body."
  @spec strip_markers(String.t()) :: {String.t(), [String.t()]}
  def strip_markers(body) when is_binary(body) do
    ids = Regex.scan(@attachment_marker, body, capture: :all_but_first) |> List.flatten()
    clean = Regex.replace(@attachment_marker, body, "") |> String.split("\n\nAttachments (open these local files):\n", parts: 2) |> hd() |> String.trim_trailing()
    {clean, ids}
  end

  def strip_markers(body), do: {body, []}

  defp normalize_all(items, opts) when is_list(items) do
    roots = Keyword.get(opts, :safe_roots, DecisionValidation.safe_roots())

    store_root =
      opts
      |> root()
      |> then(fn
        {:ok, value} -> value
        _ -> nil
      end)

    safe_roots = if store_root, do: Enum.uniq([store_root | roots]), else: roots
    Media.normalize(Enum.map(items, &media_input/1), safe_roots)
  end

  defp media_input(item) do
    %{kind: item["kind"], mime_type: item["mime_type"], locator: item["path"], byte_size: item["byte_size"], alt_text: item["alt_text"] || item["name"], caption: item["caption"]}
  end

  defp atom_keys(result) do
    %{upload_id: result["upload_id"], kind: result["kind"], mime_type: result["mime_type"], byte_size: result["byte_size"], name: result["name"]}
  end

  defp invoke(action, fields, opts) do
    with {:ok, root} <- root(opts),
         {:ok, source} <- File.read(Application.app_dir(:aiur, @source_path)),
         {:ok, {output, 0}} <- run_media_store(source, action, fields, root, opts) do
      case output |> String.split("\n", trim: true) |> List.last() |> Jason.decode() do
        {:ok, %{"ok" => result}} -> {:ok, result}
        {:ok, %{"error" => reason}} -> {:error, error_atom(reason)}
        _invalid -> {:error, :invalid_media_response}
      end
    else
      {:error, {:media_store_command, {:command_timeout, _command, _args, _timeout}}} -> {:error, :media_store_timeout}
      {:error, {:media_store_command, _reason}} -> {:error, :media_store_failed}
      {:error, _reason} = error -> error
      {:ok, {_output, _status}} -> {:error, :media_store_failed}
    end
  rescue
    _error -> {:error, :media_store_unavailable}
  end

  defp run_media_store(source, action, fields, root, opts) do
    args = ["-e", source, "--", action, Jason.encode!(Map.merge(fields, %{root: root, rules: rules()}))]
    runner = Keyword.get(opts, :command_fun, &Command.run/3)

    case runner.(System.find_executable("node") || "node", args, timeout_ms: Keyword.get(opts, :timeout_ms, @command_timeout_ms), stderr_to_stdout: true) do
      {:error, reason} -> {:error, {:media_store_command, reason}}
      result -> result
    end
  end

  defp rules do
    for kind <- [:image, :audio, :video], into: %{} do
      name = Atom.to_string(kind)
      {name, %{mime_types: Media.mime_types(kind), max_bytes: Media.max_bytes(kind)}}
    end
  end

  defp root(opts) do
    configured = Keyword.get(opts, :root, Path.join(Config.workspace_root(), ".aiur/executor-thread-media"))
    PathSafety.canonicalize(Path.expand(configured))
  rescue
    _error -> {:error, :upload_storage_unavailable}
  end

  defp error_atom("invalid_upload"), do: :invalid_upload
  defp error_atom("unsupported_attachment_type"), do: :unsupported_attachment_type
  defp error_atom("upload_too_large"), do: :upload_too_large
  defp error_atom("attachment_unknown"), do: :attachment_unknown
  defp error_atom("too_many_attachments"), do: :too_many_attachments
  defp error_atom(_reason), do: :upload_storage_unavailable
end
