defmodule Aiur.DecisionStore.JournalRepair do
  @moduledoc """
  Operator recovery for a Decision journal that replay found corrupt (#7577).

  Corruption latches the store read-only. Best-effort replay and repair both
  check each record, then fold the survivors in order. Repair quarantines
  records that fail either check. Quarantined lines
  are written byte-for-byte to a sibling `decisions.quarantine-<UTC>.ndjson`
  before the journal is atomically rewritten with the records that remain, so
  the original content is always recoverable from the two files.
  """

  alias Aiur.{DecisionProjection, Fs, Journal}
  alias Aiur.DecisionStore.{Boot, Calls, Info, Persistence}

  @type quarantined :: %{line: pos_integer(), reason: term()}
  @type report :: %{kept: non_neg_integer(), quarantined: [quarantined()], quarantine_path: Path.t() | nil}

  @spec handle_call(GenServer.from(), map()) :: tuple()
  def handle_call(_from, %{journal_repair: _job} = state), do: {:reply, {:error, :already_running}, state}
  def handle_call(_from, %{health: {:unavailable, _reason}} = state), do: {:reply, {:error, {:store_unavailable, state.health}}, state}

  def handle_call(from, state) do
    path = state.ndjson_path
    writable? = state.writable?

    notification_context =
      state
      |> Map.take([:dispatch_scheduler, :retry_delays_ms, :executor_request_publisher])
      |> Map.put(:notification_owner, self())

    task = Task.async(fn -> run(path, writable?, notification_context) end)

    # The repair worker is the sole journal writer until its replay is installed.
    job = %{task: task, from: from, writable?: writable?, deferred: []}
    {:noreply, state |> Map.put(:journal_repair, job) |> Map.put(:writable?, false)}
  end

  defp run(path, writable?, notification_context) do
    case repair(path) do
      {:ok, %{quarantined: []} = report} when writable? ->
        {:verified, report}

      {:ok, report} ->
        replayed = Boot.boot(Path.dirname(path), &Fs.sync_filesystem/0)

        repaired =
          replayed
          |> Map.merge(notification_context)
          |> Persistence.repair_projection()
          |> Map.take(Map.keys(replayed))

        {:replayed, report, repaired}

      {:error, reason} ->
        {:error, reason}
    end
  end

  @spec handle_info(term(), map()) :: tuple()
  def handle_info({ref, result}, %{journal_repair: %{task: %{ref: ref}} = job} = state) do
    Process.demonitor(ref, [:flush])
    state = state |> Map.delete(:journal_repair) |> Map.put(:writable?, job.writable?)
    {reply, state, reconcile?} = finish(result, state)
    {:noreply, state, {:continue, {:journal_repair_finish, job.from, reply, Enum.reverse(job.deferred), reconcile?}}}
  end

  def handle_info({:DOWN, ref, :process, _pid, reason}, %{journal_repair: %{task: %{ref: ref}} = job} = state) do
    failure = {:journal_repair_worker_exited, reason}
    GenServer.reply(job.from, {:error, failure})
    # The worker may have rewritten the journal before dying. Reboot from disk.
    {:stop, failure, Map.delete(state, :journal_repair)}
  end

  def handle_info(message, %{journal_repair: job} = state) do
    # Replay asynchronous receipts and timers against the replacement state.
    {:noreply, %{state | journal_repair: %{job | deferred: [message | job.deferred]}}}
  end

  def handle_info(message, state), do: Info.handle_info(message, state)

  @spec handle_cast(term(), map()) :: tuple()
  def handle_cast(message, %{journal_repair: _job} = state), do: handle_info({:"$gen_cast", message}, state)
  def handle_cast(message, state), do: Calls.handle_cast(message, state)

  @spec handle_continue(term(), map()) :: tuple()
  def handle_continue({:journal_repair_finish, from, reply, deferred, reconcile?}, state) do
    GenServer.reply(from, reply)

    # Reapply receipts before later messages can overtake them in the mailbox.
    state = Enum.reduce(deferred, state, &apply_deferred/2)
    if reconcile?, do: Boot.handle_continue(:schedule_reconciliation, state), else: {:noreply, state}
  end

  def handle_continue(message, state), do: Boot.handle_continue(message, state)

  defp apply_deferred({:"$gen_cast", message}, state) do
    {:noreply, state} = Calls.handle_cast(message, state)
    state
  end

  defp apply_deferred(message, state) do
    {:noreply, state} = Info.handle_info(message, state)
    state
  end

  @spec stop(map()) :: :ok
  def stop(%{journal_repair: %{task: task}}) do
    Task.shutdown(task, :brutal_kill)
    :ok
  end

  def stop(_state), do: :ok

  defp finish({:verified, report}, state), do: {{:ok, Map.put(report, :health, state.health)}, state, false}

  defp finish({:replayed, report, replayed}, state) do
    if state.projection_retry, do: Process.cancel_timer(state.projection_retry)

    reloaded = Map.merge(state, replayed)
    {{:ok, Map.put(report, :health, reloaded.health)}, reloaded, true}
  end

  defp finish({:error, reason}, state), do: {{:error, reason}, state, false}

  @spec repair(Path.t(), keyword()) :: {:ok, report()} | {:error, term()}
  def repair(path, opts \\ []) when is_binary(path) do
    with {:ok, kept, bad, _projection} <- scan(path) do
      write(path, kept, bad, Keyword.get(opts, :now, DateTime.utc_now()))
    end
  end

  @spec salvage(Path.t()) :: {:ok, [term()], DecisionProjection.projection()} | {:error, term()}
  def salvage(path) do
    with {:ok, kept, _bad, projection} <- scan(path) do
      {:ok, Enum.map(kept, fn {_line, {record, _raw}} -> record end), projection}
    end
  end

  defp scan(path) do
    with {:ok, %File.Stat{type: :regular}} <- File.lstat(path),
         {:ok, content} <- File.read(path) do
      {decoded, invalid} = content |> lines() |> Enum.with_index(1) |> Enum.map(&decode/1) |> Enum.split_with(&match?({:ok, _}, &1))
      {projection, kept, invalid_transitions} = DecisionProjection.salvage(Enum.map(decoded, &elem(&1, 1)))
      bad = Enum.map(invalid, &elem(&1, 1)) ++ invalid_transitions
      {:ok, kept, Enum.sort_by(bad, &elem(&1, 0)), projection}
    else
      {:ok, %File.Stat{type: type}} -> {:error, {:not_a_regular_file, type}}
      {:error, reason} -> {:error, reason}
    end
  end

  defp lines(content) do
    case String.split(content, "\n") do
      [""] -> []
      parts -> if List.last(parts) == "", do: Enum.drop(parts, -1), else: parts
    end
  end

  defp decode({raw, line}) do
    with {:ok, decoded} <- Jason.decode(raw),
         {:ok, record} <- DecisionProjection.decode_record(decoded) do
      {:ok, {line, {record, raw}}}
    else
      {:error, %Jason.DecodeError{}} -> {:error, {line, :invalid_json, raw}}
      {:error, reason} -> {:error, {line, reason, raw}}
    end
  end

  defp write(_path, kept, [], _now), do: {:ok, %{kept: length(kept), quarantined: [], quarantine_path: nil}}

  defp write(path, kept, bad, now) do
    stamp = DateTime.to_iso8601(now, :basic)
    quarantine_path = Path.join(Path.dirname(path), "decisions.quarantine-#{stamp}.ndjson")

    # The quarantine copy is durable before the journal drops those lines.
    with :ok <- Fs.atomic_write(quarantine_path, Enum.map(bad, &[elem(&1, 2), "\n"]), fsync: true, mode: 0o600),
         :ok <- Journal.rewrite(path, Enum.map(kept, fn {_line, {_record, raw}} -> [raw, "\n"] end)) do
      {:ok,
       %{
         kept: length(kept),
         quarantined: Enum.map(bad, fn {line, reason, _raw} -> %{line: line, reason: reason} end),
         quarantine_path: quarantine_path
       }}
    end
  end
end
