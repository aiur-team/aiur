defmodule Aiur.ExecutorWakeInbox.HostAlerts do
  @moduledoc false

  require Logger

  alias Aiur.Config.Paths
  alias Aiur.Events.Sanitizer
  alias Aiur.ExecutorWakeProjection

  @interval_ms 10_000
  @filename ~r/\A[0-9a-f]{64}\.json\z/

  @spec directory() :: Path.t() | nil
  def directory do
    case Paths.daemon_heartbeat_path() do
      {:ok, path} -> path <> ".alerts"
      {:error, _reason} -> nil
    end
  end

  @spec schedule(Path.t() | nil) :: :ok
  def schedule(nil), do: :ok

  def schedule(_dir) do
    Process.send_after(self(), :host_alerts, @interval_ms)
    :ok
  end

  @spec read(Path.t() | nil) :: [{Path.t(), map()}]
  def read(nil), do: []

  def read(dir) do
    case File.ls(dir) do
      {:ok, names} -> names |> Enum.filter(&Regex.match?(@filename, &1)) |> Enum.sort() |> Enum.take(100) |> Enum.flat_map(&read_record(dir, &1))
      {:error, :enoent} -> []
      {:error, reason} -> logged_error(dir, reason)
    end
  end

  @spec archive(Path.t()) :: :ok
  def archive(path) do
    delivered = Path.join(Path.dirname(path), "delivered")

    with :ok <- File.mkdir_p(delivered), :ok <- File.rename(path, Path.join(delivered, Path.basename(path))) do
      :ok
    else
      {:error, :enoent} ->
        :ok

      {:error, reason} ->
        _ = logged_error(path, reason)
        :ok
    end
  end

  defp read_record(dir, name) do
    path = Path.join(dir, name)

    if File.regular?(Path.join([dir, "delivered", name])) do
      _ = File.rm(path)
      []
    else
      decode_record(path, name)
    end
  end

  defp decode_record(path, name) do
    with {:ok, %{type: :regular, size: size}} when size <= 16_384 <- File.lstat(path),
         {:ok, body} <- File.read(path),
         {:ok, alert} <- Jason.decode(body),
         {:ok, wake} <- wake_record(alert, name) do
      [{path, wake}]
    else
      {:error, :enoent} ->
        []

      other ->
        _ = File.rename(path, path <> ".unreadable")
        logged_error(path, other)
    end
  end

  defp wake_record(%{"source" => source, "id" => id, "message" => message, "observed_at" => at}, file)
       when is_binary(source) and is_binary(id) and is_binary(message) and is_binary(at) and byte_size(message) in 1..2048 do
    expected = :crypto.hash(:sha256, Jason.encode!([source, id])) |> Base.encode16(case: :lower)

    with true <- name?(source, 80) and name?(id, 128) and file == expected <> ".json",
         {:ok, observed_at, _} <- DateTime.from_iso8601(at),
         text when text != "" <- message |> Sanitizer.strip_untrusted_text() |> String.trim(),
         {:ok, record} <- ExecutorWakeProjection.project(%{topic: "system.host.alert", needs_attention: true}) do
      {:ok,
       Map.merge(record, %{
         "host_alert_key" => expected,
         "host_alert_id" => id,
         "host_alert_source" => source,
         "message" => text,
         "observed_at" => DateTime.to_iso8601(observed_at),
         "untrusted_fields" => ["message"]
       })}
    else
      _ -> {:error, :invalid_host_alert}
    end
  end

  defp wake_record(_alert, _file), do: {:error, :invalid_host_alert}

  defp name?(value, length), do: byte_size(value) in 1..length and Regex.match?(~r/\A[A-Za-z0-9_.-]+\z/, value)

  defp logged_error(path, reason) do
    Logger.warning("host_alert_inbox path=#{path} error=#{inspect(reason, printable_limit: 0)}")
    []
  end
end
