defmodule VoiceConverse.Ports do
  @moduledoc """
  Port deadlines and the one helper that enforces them.

  A timeout or exit becomes `{:error, :unavailable}`, never an empty value that could read as
  "idle" or "nothing open".
  """

  @deadlines_ms %{brief: 100, details: 300, ask: 300, instruct: 300, answer: 300, fetch: 50, token: 50, host_tool: 300}

  @type op :: :brief | :details | :ask | :instruct | :answer | :fetch | :token | :host_tool

  @spec deadline_ms(op()) :: pos_integer()
  def deadline_ms(op), do: Map.fetch!(@deadlines_ms, op)

  @doc """
  Calls `module.fun(*args)` in a monitored process under the deadline for `op`.

  `deadline` overrides that deadline; tests of the result path pass `:infinity` so a slow
  scheduler cannot turn a healthy port into `{:error, :unavailable}`.
  """
  @spec call_port(module(), atom(), [term()], op(), timeout() | nil) :: term() | {:error, :unavailable}
  def call_port(module, fun, args, op, deadline \\ nil) do
    parent = self()
    ref = make_ref()
    {pid, mon} = spawn_monitor(fn -> send(parent, {ref, apply(module, fun, args)}) end)

    receive do
      {^ref, result} ->
        Process.demonitor(mon, [:flush])
        result

      {:DOWN, ^mon, :process, ^pid, _reason} ->
        {:error, :unavailable}
    after
      deadline || deadline_ms(op) ->
        Process.exit(pid, :kill)
        Process.demonitor(mon, [:flush])

        receive do
          {^ref, _late} -> :ok
        after
          0 -> :ok
        end

        {:error, :unavailable}
    end
  end
end
