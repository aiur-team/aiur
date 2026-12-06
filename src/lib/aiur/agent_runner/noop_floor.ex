defmodule Aiur.AgentRunner.NoopFloor do
  @moduledoc """
  Decides whether a run of no-op turns is a real stall (#8746).

  The no-op cap alone trips after N quick idle turns, which sends a worker
  waiting out a short job (a lint run inside one turn) to `agent:error`. The
  cap trips only when the count is reached and at least `@floor_ms` has passed
  since the first no-op turn. Waits on CI or a draft PR are handled earlier by
  their own handoff paths.
  """

  @floor_ms 20 * 60_000

  @spec stalled?(map(), map()) :: boolean()
  def stalled?(progress, %{opts: opts}) do
    floor = Keyword.get_lazy(opts, :noop_floor_ms, fn -> Application.get_env(:aiur, :noop_floor_ms, @floor_ms) end)
    now = Keyword.get_lazy(opts, :noop_now_ms, fn -> System.monotonic_time(:millisecond) end)

    case Map.get(progress, :noop_since) do
      since when is_integer(since) -> now - since >= floor
      _none -> true
    end
  end
end
