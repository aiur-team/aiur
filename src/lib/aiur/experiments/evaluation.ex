defmodule Aiur.Experiments.Evaluation do
  @moduledoc false

  @spec start(map(), GenServer.from(), (-> term()), (term() -> term())) :: tuple()
  def start(%{evaluation: nil} = state, from, prepare, finish) do
    {:noreply,
     launch(
       state,
       prepare,
       fn result, state ->
         GenServer.reply(from, finish.(result))
         state
       end,
       state.evaluation_timeout_ms
     )}
  end

  def start(state, _from, _prepare, _finish), do: {:reply, {:error, :evaluation_busy}, state}

  @spec start_async(map(), map(), (-> term()), (term(), map() -> map()), pos_integer()) :: tuple()
  def start_async(%{evaluation: nil} = state, receipt, prepare, finish, timeout_ms),
    do: {:reply, {:ok, receipt}, launch(state, prepare, finish, timeout_ms)}

  def start_async(state, _receipt, _prepare, _finish, _timeout_ms),
    do: {:reply, {:error, :evaluation_busy}, state}

  @spec report_progress(map(), map()) :: :ok
  def report_progress(%{freeze_progress: report}, progress) do
    report.(progress)
    :ok
  end

  def report_progress(_ctx, _progress), do: :ok

  defp launch(state, prepare, finish, timeout_ms) do
    owner = self()
    token = make_ref()

    {:ok, pid} =
      Task.Supervisor.start_child(Aiur.TaskSupervisor, fn ->
        send(owner, {:evaluation_finished, token, protected(prepare)})
      end)

    monitor = Process.monitor(pid)
    timer = Process.send_after(owner, {:evaluation_timeout, token}, timeout_ms)
    job = %{pid: pid, token: token, monitor: monitor, timer: timer, finish: finish}
    %{state | evaluation: job}
  end

  @spec handle(term(), map()) :: tuple()
  def handle({:evaluation_finished, token, result}, %{evaluation: %{token: token}} = state), do: complete(state, result)

  def handle({:evaluation_timeout, token}, %{evaluation: %{token: token} = job} = state) do
    Process.exit(job.pid, :kill)
    complete(state, {:error, :evaluation_timeout})
  end

  def handle({:DOWN, monitor, :process, _pid, reason}, %{evaluation: %{monitor: monitor}} = state),
    do: complete(state, {:error, {:evaluation_failed, reason}})

  def handle(_message, state), do: {:noreply, state}

  @spec stop(map()) :: :ok
  def stop(%{evaluation: nil}), do: :ok

  def stop(%{evaluation: job}) do
    Process.exit(job.pid, :kill)
    :ok
  end

  defp complete(%{evaluation: job} = state, result) do
    Process.cancel_timer(job.timer)
    Process.demonitor(job.monitor, [:flush])
    {:noreply, job.finish.(result, %{state | evaluation: nil})}
  end

  defp protected(prepare) do
    prepare.()
  rescue
    error -> {:error, {:evaluation_failed, Exception.message(error)}}
  catch
    kind, reason -> {:error, {:evaluation_failed, {kind, reason}}}
  end
end
