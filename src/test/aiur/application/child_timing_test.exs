defmodule Aiur.Application.ChildTimingTest do
  use ExUnit.Case, async: true
  import ExUnit.CaptureLog
  alias Aiur.Application.ChildTiming

  def start(pid) do
    send(pid, {:child_start_entered, self()})

    receive do
      :release -> :ok
    end

    {:ok, pid}
  end

  test "a child slower than the threshold is named while it starts and again with its elapsed time" do
    me = self()
    [slow, fast] = ChildTiming.wrap([%{id: :slow_child, start: {__MODULE__, :start, [me]}}, %{id: :fast_child, start: {__MODULE__, :fast_start, [me]}}], 100)
    assert slow.id == :slow_child
    assert slow.modules == [__MODULE__]

    log =
      capture_log(fn ->
        task = Task.async(fn -> ChildTiming.start(:slow_child, {__MODULE__, :start, [me]}, 100, me) end)
        assert_receive {:child_start_entered, starter}, 1_000
        assert_receive {:child_start_slow, :slow_child, 100}, 1_000
        send(starter, :release)
        assert {:ok, ^me} = Task.await(task)
        assert {:ok, ^me} = apply_start(fast)
      end)

    assert log =~ "aiur_boot phase=child_start_slow child=:slow_child elapsed_ms=100"
    assert [_, elapsed] = Regex.run(~r/phase=child_started child=:slow_child elapsed_ms=(\d+)/, log)
    assert String.to_integer(elapsed) >= 100
    refute log =~ "fast_child"
  end

  def fast_start(pid), do: {:ok, pid}

  test "the application supervisor starts every child through the timing wrapper" do
    {:ok, sup} = Aiur.Application.start_supervisor([%{id: :timed_child, start: {Agent, :start_link, [fn -> :ok end]}}])
    assert {:ok, %{start: {ChildTiming, :start, [:timed_child, {Agent, :start_link, _}, 2_000]}}} = :supervisor.get_childspec(sup, :timed_child)
    Supervisor.stop(sup)
  end

  defp apply_start(%{start: {module, function, args}}), do: apply(module, function, args)
end
