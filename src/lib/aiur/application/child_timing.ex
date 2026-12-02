defmodule Aiur.Application.ChildTiming do
  @moduledoc """
  Wraps each boot child's start so a slow or hung `init/1` names its child in the log (#8264).

  A child still starting after the threshold logs `aiur_boot phase=child_start_slow`; when it
  finally returns, `phase=child_started` records the elapsed time.
  """
  require Logger

  @slow_ms 2_000

  @doc "Rewrites every child spec's start MFA to go through `start/3`; ids, modules and restart policy are untouched."
  @spec wrap([Supervisor.child_spec() | {module(), term()} | module()], non_neg_integer()) :: [Supervisor.child_spec()]
  def wrap(children, slow_ms \\ @slow_ms) do
    Enum.map(children, fn child ->
      spec = Supervisor.child_spec(child, [])
      # `modules` defaults to the start module, so pin the real one before the start is rewritten.
      spec |> Map.put_new(:modules, [elem(spec.start, 0)]) |> Map.put(:start, {__MODULE__, :start, [spec.id, spec.start, slow_ms]})
    end)
  end

  @doc false
  @spec start(term(), {module(), atom(), list()}, non_neg_integer()) :: term()
  def start(id, {module, function, args}, slow_ms) do
    start(id, {module, function, args}, slow_ms, nil)
  end

  @doc false
  @spec start(term(), {module(), atom(), list()}, non_neg_integer(), pid() | nil) :: term()
  def start(id, {module, function, args}, slow_ms, observer) do
    started_at = System.monotonic_time(:millisecond)
    {:ok, timer} = :timer.apply_after(slow_ms, __MODULE__, :log_slow, [id, slow_ms, observer])

    try do
      apply(module, function, args)
    after
      :timer.cancel(timer)
      elapsed = System.monotonic_time(:millisecond) - started_at
      if elapsed >= slow_ms, do: Logger.warning("aiur_boot phase=child_started child=#{inspect(id)} elapsed_ms=#{elapsed}")
    end
  end

  @doc false
  @spec log_slow(term(), non_neg_integer()) :: :ok
  def log_slow(id, elapsed_ms), do: log_slow(id, elapsed_ms, nil)

  @doc false
  @spec log_slow(term(), non_neg_integer(), pid() | nil) :: :ok
  def log_slow(id, elapsed_ms, observer) do
    Logger.warning("aiur_boot phase=child_start_slow child=#{inspect(id)} elapsed_ms=#{elapsed_ms}")
    if is_pid(observer), do: send(observer, {:child_start_slow, id, elapsed_ms})
    :ok
  end
end
