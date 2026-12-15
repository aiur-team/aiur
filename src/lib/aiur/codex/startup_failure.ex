defmodule Aiur.Codex.StartupFailure do
  @moduledoc """
  Durable, bounded diagnostics for Codex startup.

  This file belongs to the daemon's run log, so it exists even when the agent
  workspace transcript has not been created. JSON-RPC frames are never copied.
  """

  require Logger
  alias Aiur.Config.Paths

  @max_excerpt_chars 250
  @max_skills_path_chars 500

  @spec record(String.t() | nil, String.t() | nil, integer(), String.t()) :: :ok
  def record(identifier, attempt_id, status, output)
      when is_binary(identifier) and is_integer(status) and is_binary(output) do
    record_with_writer(identifier, attempt_id, status, output, &File.write(&1, &2, [:append]))
  end

  def record(_identifier, _attempt_id, _status, _output), do: :ok

  @doc false
  @spec record_with_writer(String.t() | nil, String.t() | nil, integer(), String.t(), (String.t(), String.t() -> :ok | {:error, term()})) :: :ok
  def record_with_writer(identifier, attempt_id, status, output, writer)
      when is_binary(identifier) and is_integer(status) and is_binary(output) and is_function(writer, 2) do
    record = %{
      ticket: identifier,
      attempt_id: attempt_id,
      observed_at: DateTime.utc_now() |> DateTime.to_iso8601(),
      reason_class: "port_exit",
      exit_status: status,
      diagnostic: safe_excerpt(output)
    }

    append_record(identifier, record, writer)
  end

  def record_with_writer(_identifier, _attempt_id, _status, _output, _writer), do: :ok

  @doc false
  @spec record_skills_warning(String.t() | nil, String.t() | nil, String.t()) :: :ok
  def record_skills_warning(identifier, attempt_id, path) when is_binary(identifier) and is_binary(path) do
    record = %{
      ticket: identifier,
      attempt_id: attempt_id,
      observed_at: DateTime.utc_now() |> DateTime.to_iso8601(),
      reason_class: "skills_node_modules",
      diagnostic: skills_diagnostic(path)
    }

    append_record(identifier, record, &File.write(&1, &2, [:append]))
  end

  def record_skills_warning(_identifier, _attempt_id, _path), do: :ok

  @doc false
  @spec skills_diagnostic(Path.t()) :: String.t()
  def skills_diagnostic(path) when is_binary(path) do
    path =
      if String.valid?(path) do
        path
        |> String.replace(~r{(?i)((?:authorization|password|secret|token|credentials?|api[\s_-]*key|session[_-]?key|cookie)\s*[:=]\s*)[^/]+}, "\\1[redacted]")
        |> String.replace(~r/(?i)\b(?:sk|ghp|github_pat|glpat|xox[baprs])[-_][A-Za-z0-9_-]{12,}/, "[redacted value]")
        |> String.replace(~r/[A-Za-z0-9+_=-]{40,}/, "[redacted value]")
        |> String.slice(-@max_skills_path_chars, @max_skills_path_chars)
      else
        "[non-UTF-8 path]"
      end

    "Codex skills contain node_modules at #{inspect(path)}; thread startup may be delayed"
  end

  defp append_record(identifier, record, writer) do
    path = Path.join(Paths.log_root_dir(), "#{Paths.repo_name()}.#{Paths.sanitize(identifier)}.startup-failures.ndjson")

    with :ok <- File.mkdir_p(Path.dirname(path)),
         :ok <- File.touch(path),
         :ok <- File.chmod(path, 0o600),
         :ok <- prune_records(path),
         :ok <- writer.(path, Jason.encode!(record) <> "\n") do
      :ok
    else
      {:error, reason} -> Logger.warning("Could not persist Codex startup failure for #{identifier}: #{inspect(reason)}")
    end

    :ok
  end

  defp prune_records(path) do
    # ponytail: rewrite these small records; use streaming if the 50-record limit grows.
    with {:ok, body} <- File.read(path),
         records = String.split(body, "\n", trim: true),
         true <- length(records) >= 50,
         :ok <- Aiur.Fs.atomic_write(path, records |> Enum.take(-49) |> Enum.map(&(&1 <> "\n")), mode: 0o600, fsync: true) do
      :ok
    else
      false -> :ok
      {:error, reason} -> Logger.warning("Could not prune startup failures: #{inspect(reason)}")
    end

    :ok
  end

  @doc false
  @spec safe_excerpt(String.t()) :: String.t()
  def safe_excerpt(output) when is_binary(output) do
    output
    |> String.replace(~r/\e\[[0-?]*[ -\/]*[@-~]/, "")
    |> String.split("\n")
    |> Enum.reject(&protocol_frame?/1)
    |> Enum.map(&redact_line/1)
    |> Enum.reject(&(&1 == ""))
    |> Enum.take(-4)
    |> Enum.join("\n")
    |> then(&String.slice(&1, max(String.length(&1) - @max_excerpt_chars, 0), @max_excerpt_chars))
  rescue
    _ -> "[diagnostic unavailable]"
  end

  defp protocol_frame?(line) do
    String.starts_with?(String.trim_leading(line), ["{", "["])
  end

  defp redact_line(line) do
    line = String.trim(line)

    if String.match?(line, ~r/(authorization|bearer|password|secret|token|invite|grant|credential|api[\s_-]*key|session[_-]?key|cookie)/i) do
      "[redacted sensitive output]"
    else
      line
      |> String.replace(~r{https?://\S+}, "[redacted URL]")
      |> String.replace(~r/[A-Za-z0-9+_=-]{40,}/, "[redacted value]")
    end
  end
end
