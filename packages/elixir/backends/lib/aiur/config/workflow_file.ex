defmodule Aiur.Config.WorkflowFile do
  @moduledoc "Reads explicit workflow files and resolves paths relative to the supplied file."

  @type loaded_workflow :: %{config: map(), prompt: String.t(), prompt_template: String.t()}

  @spec parse_config(binary(), Path.t(), (map(), Path.t() -> map())) :: {:ok, loaded_workflow()} | {:error, term()}
  def parse_config(content, path, transform \\ fn config, _path -> config end) when is_binary(content) and is_binary(path) do
    if legacy_config_path?(path) do
      {:error, legacy_config_error(path)}
    else
      parse(content, path, transform)
    end
  end

  @doc "Loads a workflow from an explicit path, including its sibling files."
  @spec load(Path.t(), (map(), Path.t() -> map())) :: {:ok, loaded_workflow()} | {:error, term()}
  def load(path, transform \\ fn config, _path -> config end) when is_binary(path) do
    if legacy_config_path?(path) do
      {:error, legacy_config_error(path)}
    else
      case File.read(path) do
        {:ok, content} ->
          parse(content, path, transform)

        {:error, reason} ->
          {:error, {:missing_workflow_file, path, reason}}
      end
    end
  end

  @doc false
  @spec legacy_config_path?(Path.t()) :: boolean()
  def legacy_config_path?(path), do: String.ends_with?(Path.basename(path), ".aiurconfig")

  @doc false
  @spec legacy_config_error(Path.t()) :: String.t()
  def legacy_config_error(path) do
    destination =
      if Path.basename(path) == ".aiurconfig" do
        Path.join([Path.dirname(path), ".aiur", "config"])
      else
        Path.rootname(path, ".aiurconfig") <> ".yaml"
      end

    "#{path} is no longer supported. Move it to #{destination}. " <>
      "Keep relative prompt_file and hooks_file paths valid from the new config directory."
  end

  @doc false
  @spec resolved_prewarm_file_path(Path.t()) :: Path.t() | nil
  def resolved_prewarm_file_path(path) when is_binary(path) do
    with {:ok, content} <- File.read(path),
         {:ok, config} <- yaml_to_map(content),
         %{} = prewarm <- Map.get(config, "prewarm"),
         rel when is_binary(rel) and rel != "" <- Map.get(prewarm, "base_build_file") do
      Path.expand(rel, Path.dirname(path))
    else
      _ -> nil
    end
  end

  # The config is pure YAML. An optional `prompt_file:` key points at a
  # sibling markdown template, resolved relative to the config file's directory.
  defp parse(content, path, transform) do
    case yaml_to_map(content) do
      {:ok, config} ->
        config = transform.(config, path)

        with {:ok, config} <- resolve_hooks(config, path),
             {:ok, config} <- resolve_prewarm(config, path),
             {:ok, config} <- resolve_alerts(config, path) do
          resolve_prompt(config, path)
        else
          {:error, reason} -> {:error, reason}
        end

      {:error, :workflow_front_matter_not_a_map} ->
        {:error, :workflow_front_matter_not_a_map}

      {:error, reason} ->
        {:error, {:workflow_parse_error, reason}}
    end
  end

  # An optional `hooks_file:` key points at a sibling YAML file (`hooks`, resolved
  # relative to the config directory) whose keys become the `hooks:` map, keeping
  # multi-line hook scripts out of the main config. When set it replaces any inline
  # `hooks:` block; when absent the inline block (if any) is used unchanged.
  defp resolve_hooks(config, path) do
    case Map.get(config, "hooks_file") do
      rel when is_binary(rel) and rel != "" ->
        resolved = Path.expand(rel, Path.dirname(path))

        case read_hooks_file(resolved) do
          {:ok, hooks} -> {:ok, Map.put(config, "hooks", hooks)}
          {:error, reason} -> {:error, reason}
        end

      _ ->
        {:ok, config}
    end
  end

  # Split the read from the parse so a missing/unreadable file and a malformed
  # (or non-map) one get distinct errors. yaml_to_map returns
  # {:error, :workflow_front_matter_not_a_map} for non-map YAML, so a successful
  # decode is always a map — no non-map success case to handle.
  defp read_hooks_file(resolved) do
    case File.read(resolved) do
      {:ok, content} ->
        case yaml_to_map(content) do
          {:ok, hooks} -> {:ok, hooks}
          {:error, reason} -> {:error, {:invalid_hooks_file, resolved, reason}}
        end

      {:error, reason} ->
        {:error, {:missing_hooks_file, resolved, reason}}
    end
  end

  # An optional `base_build_file:` under `prewarm:` points at a sibling script
  # (convention `prewarm`, resolved relative to the config dir) whose raw shell
  # contents become `prewarm.base_build` — keeping the multi-line build command
  # out of the main config, mirroring `hooks_file`. When absent, an inline
  # `base_build:` (if any) is used unchanged.
  defp resolve_prewarm(config, path) do
    with %{} = prewarm <- Map.get(config, "prewarm"),
         true <- Map.get(prewarm, "enabled", false),
         rel when is_binary(rel) and rel != "" <- Map.get(prewarm, "base_build_file") do
      resolved = Path.expand(rel, Path.dirname(path))

      case File.read(resolved) do
        {:ok, content} ->
          {:ok, put_in(config, ["prewarm", "base_build"], String.trim(content))}

        {:error, reason} ->
          {:error, {:missing_prewarm_file, resolved, reason}}
      end
    else
      _ -> {:ok, config}
    end
  end

  # An optional `alerts.alerts_file:` key points at a sibling topic→sound mapping
  # file (convention `.aiur/alerts`). A *relative* value is anchored to the config
  # dir — mirroring `hooks_file`/`prompt_file` — so `alerts_file: alerts` resolves
  # next to the config regardless of the daemon's cwd. Absolute and `~/` paths are
  # left untouched (expanded later by `Aiur.Alerts`); an absent or empty value is
  # left as-is so the bundled `.aiur/alerts` fallback still applies. The pointed-at
  # file is read lazily at emit time, so a missing file is not an error here.
  defp resolve_alerts(config, path) do
    with %{} = alerts <- Map.get(config, "alerts"),
         rel when is_binary(rel) and rel != "" <- Map.get(alerts, "alerts_file"),
         true <- relative_alerts_file?(rel) do
      resolved = Path.expand(rel, Path.dirname(path))
      {:ok, put_in(config, ["alerts", "alerts_file"], resolved)}
    else
      _ -> {:ok, config}
    end
  end

  # Absolute and `~/`-prefixed paths are honoured verbatim by `Aiur.Alerts`, so
  # only a relative value needs config-dir anchoring.
  defp relative_alerts_file?("/" <> _), do: false
  defp relative_alerts_file?("~/" <> _), do: false
  defp relative_alerts_file?(_rel), do: true

  defp resolve_prompt(config, path) do
    case Map.get(config, "prompt_file") do
      rel when is_binary(rel) and rel != "" ->
        resolved = Path.expand(rel, Path.dirname(path))

        case File.read(resolved) do
          {:ok, body} ->
            prompt = String.trim(body)
            {:ok, %{config: config, prompt: prompt, prompt_template: prompt}}

          {:error, reason} ->
            {:error, {:missing_prompt_file, resolved, reason}}
        end

      _ ->
        {:ok, %{config: config, prompt: "", prompt_template: ""}}
    end
  end

  @doc """
  Resolves the absolute path of the `prompt_file:` referenced by the config at
  `config_path`, or `nil` when the key is absent or the config cannot be read.
  Used by `WorkflowStore` to detect prompt-template edits during change polling.
  """
  @spec resolved_prompt_file_path(Path.t()) :: Path.t() | nil
  def resolved_prompt_file_path(config_path) when is_binary(config_path) do
    with {:ok, content} <- File.read(config_path),
         {:ok, config} <- yaml_to_map(content),
         rel when is_binary(rel) and rel != "" <- Map.get(config, "prompt_file") do
      Path.expand(rel, Path.dirname(config_path))
    else
      _ -> nil
    end
  end

  @doc """
  Resolves the absolute path of the hooks file referenced by `hooks_file:` in the
  config (relative to the config directory), or nil when none is set.

  Used by `WorkflowStore` to detect hook-file edits during change polling.
  """
  @spec resolved_hooks_file_path(Path.t()) :: Path.t() | nil
  def resolved_hooks_file_path(config_path) when is_binary(config_path) do
    with {:ok, content} <- File.read(config_path),
         {:ok, config} <- yaml_to_map(content),
         rel when is_binary(rel) and rel != "" <- Map.get(config, "hooks_file") do
      Path.expand(rel, Path.dirname(config_path))
    else
      _ -> nil
    end
  end

  @doc false
  @spec yaml_to_map(binary()) :: {:ok, map()} | {:error, term()}
  def yaml_to_map(content) do
    if String.trim(content) == "" do
      {:ok, %{}}
    else
      case Aiur.Yaml.read_from_string(content) do
        {:ok, decoded} when is_map(decoded) -> {:ok, decoded}
        {:ok, _} -> {:error, :workflow_front_matter_not_a_map}
        {:error, reason} -> {:error, reason}
      end
    end
  end
end
