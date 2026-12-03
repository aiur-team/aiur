defmodule Aiur.RunTelemetry do
  @moduledoc """
  Facade for daemon-owned run telemetry.

  Callers use this module without coordinating with the telemetry supervisor.
  When telemetry is disabled, or while the writer is unavailable, recording is a
  fail-open no-op so diagnostics can never become an orchestration dependency.
  """

  alias Aiur.Config
  alias Aiur.LogFile
  alias Aiur.RunTelemetry.{CaptureGaps, Cohort, Lifecycle, UsageCapture, WindowEventSources, Writer}

  @filename "telemetry.ndjson"
  # Version 2 adds the dispatch-time complexity estimate to lifecycle records.
  @schema_version 3
  @boot_state_key {__MODULE__, :boot_state}
  @telemetry_enabled_key {__MODULE__, :telemetry_enabled}

  @doc false
  @spec capture_usage(String.t(), Aiur.TrackerIdentity.t() | nil) :: :ok
  def capture_usage(ticket, identity) do
    if Lifecycle.enabled?(), do: UsageCapture.capture(ticket, identity)
    :ok
  end

  @doc "Quota-accounted GitHub evidence for an experiment window."
  @spec window_event_sources(String.t(), map(), map(), keyword()) :: {map(), [String.t()]}
  def window_event_sources(repo, sources, range, opts), do: WindowEventSources.fetch(repo, sources, range, opts)

  @doc "Lifecycle state and reason label suffixes used by GitHub issue history."
  @spec ticket_label_suffixes() :: {[String.t()], [String.t()]}
  defdelegate ticket_label_suffixes(), to: WindowEventSources

  @doc false
  @spec work_kind([String.t()], String.t() | nil) :: String.t()
  def work_kind(labels, title), do: Cohort.work_kind(labels, title)

  @doc false
  @spec workflow_runs(String.t(), String.t(), map(), keyword()) :: {:ok, [map()]} | {:partial, [map()]} | {:error, term()}
  def workflow_runs(repo, branch, range, opts \\ []), do: WindowEventSources.workflow_runs(repo, branch, range, opts)

  @doc "Current durable telemetry schema version."
  @spec schema_version() :: pos_integer()
  def schema_version, do: @schema_version

  @doc false
  @spec start_boot() :: :ok
  def start_boot do
    enabled? = Config.telemetry_enabled?()
    :persistent_term.put(@telemetry_enabled_key, enabled?)

    if enabled? do
      :persistent_term.put(@boot_state_key, new_boot_state())
    else
      CaptureGaps.record()
    end

    :ok
  end

  @doc """
  Whether telemetry recording is enabled.

  The value is cached at boot via `start_boot/0` and does not reflect live
  config changes — operators must restart the daemon to apply an
  `observability.telemetry_enabled` change.
  """
  @spec telemetry_enabled?() :: boolean()
  def telemetry_enabled? do
    :persistent_term.get(@telemetry_enabled_key, true)
  end

  @doc "Delegates to `Aiur.Boot.run_id/0` so telemetry never reports a stale id after a test reboot."
  @spec boot_id() :: String.t()
  def boot_id, do: Aiur.Boot.run_id()

  @doc "Delegates to `Aiur.Boot.started_at/0`."
  @spec boot_started_at() :: DateTime.t()
  def boot_started_at, do: Aiur.Boot.started_at()

  @doc false
  @spec next_sequence() :: pos_integer()
  def next_sequence do
    :atomics.add_get(boot_state().sequence_counter, 1, 1)
  end

  @doc "Canonical telemetry stream beside the configured daemon log."
  @spec telemetry_file() :: Path.t()
  def telemetry_file do
    log_file =
      case Application.get_env(:aiur, :log_file) do
        path when is_binary(path) and path != "" -> path
        _other -> LogFile.default_log_file()
      end

    Path.join(Path.dirname(log_file), @filename)
  end

  @doc false
  @spec telemetry_retention() :: [
          max_bytes: pos_integer(),
          max_age_days: pos_integer(),
          prune_interval_bytes: pos_integer()
        ]
  def telemetry_retention, do: Aiur.Config.telemetry_retention()

  @doc "Best-effort append of one telemetry record."
  @spec record(atom() | String.t(), map()) :: :ok
  def record(kind, attributes \\ %{}), do: record(kind, attributes, [])

  @doc false
  @spec record(atom() | String.t(), map(), keyword()) :: :ok
  def record(kind, attributes, opts)
      when (is_atom(kind) or is_binary(kind)) and is_map(attributes) and is_list(opts) do
    if telemetry_enabled?() do
      writer = Keyword.get(opts, :writer, Writer)
      Writer.record(writer, kind, attributes, Keyword.delete(opts, :writer))
    end

    :ok
  rescue
    _error -> :ok
  catch
    :exit, _reason -> :ok
  end

  def record(_kind, _attributes, _opts), do: :ok

  @doc false
  @spec record_batch([{atom() | String.t(), map()}], keyword()) :: :ok
  def record_batch(records, opts \\ [])

  def record_batch(records, opts) when is_list(records) and is_list(opts) do
    if telemetry_enabled?() do
      writer = Keyword.get(opts, :writer, Writer)
      Writer.record_batch(writer, records, Keyword.delete(opts, :writer))
    end

    :ok
  rescue
    _error -> :ok
  catch
    :exit, _reason -> :ok
  end

  def record_batch(_records, _opts), do: :ok

  defp boot_state do
    case :persistent_term.get(@boot_state_key, :unset) do
      :unset -> initialize_boot_state()
      state -> state
    end
  end

  defp initialize_boot_state do
    state = new_boot_state()
    :persistent_term.put(@boot_state_key, state)
    state
  end

  defp new_boot_state do
    %{sequence_counter: :atomics.new(1, signed: false)}
  end
end
