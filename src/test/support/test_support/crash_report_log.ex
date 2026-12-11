defmodule Aiur.TestSupport.CrashReportLog do
  @moduledoc false
  # `Aiur.LogFile` removes the console handler and the per-run test log is deleted,
  # so a CI shard kept no record of which process crashed first (#4988).
  # ponytail: Elixir's `handle_sasl_reports: false` stops supervisor and proc_lib reports
  # before any handler; only translated crash reports (GenServer, Task, gen_statem) arrive.

  @doc "Copies every crash report to `path`; no-op without a path."
  @spec install(String.t() | nil, atom()) :: :ok
  def install(path, handler \\ __MODULE__)
  def install(path, _handler) when path in [nil, ""], do: :ok

  def install(path, handler) do
    File.mkdir_p!(Path.dirname(path))

    config = %{
      level: :error,
      filter_default: :stop,
      filters: [crash_report: {&__MODULE__.crash_report/2, nil}],
      formatter: Logger.Formatter.new(format: "$time [$level] $metadata$message\n", metadata: [:registered_name, :pid]),
      config: %{file: String.to_charlist(path)}
    }

    case :logger.add_handler(handler, :logger_std_h, config) do
      :ok -> :ok
      {:error, {:already_exist, ^handler}} -> :ok
    end
  end

  @doc false
  def crash_report(%{meta: %{crash_reason: _reason}} = event, _extra), do: event
  def crash_report(_event, _extra), do: :stop
end
