defmodule Aiur.AgentControlCLI.Rework do
  @moduledoc """
  `aiur rework <n> --reason <text>`: send a ticket back to `agent:rework`
  without touching its pull request.

  Relabelling by hand raced the worker's in-flight turn: its review handoff
  and the CI lifecycle moved the ticket to `ci-wait`, where `aiur resume` is
  refused (Open-Games #327). This command pins rework on the running entry,
  queues the reason (its fence then holds rework until the worker has it),
  writes the label, and asks for a worker turn.
  """

  import Aiur.ControlCLI.Protocol
  import Aiur.Orchestrator.ControlCLI, only: [control_status_snapshot: 0]
  import Aiur.Orchestrator.ControlCLI.Output, only: [canonical_identifier: 1, target_matches?: 2]

  alias Aiur.ControlCall.KeyedReceipt
  alias Aiur.Orchestrator.OperatorMessages.ExternalRework
  alias Aiur.Orchestrator.{OverrideRecovery, PauseResume, TicketTransition}
  alias Aiur.Ownership.{ReworkForwarder, ReworkRoute}

  @spec rework(String.t(), String.t()) :: :ok
  def rework(issue, reason), do: rework(issue, reason, [])

  @doc false
  @spec rework(String.t(), String.t(), keyword()) :: :ok
  def rework(issue, reason, deps) when is_binary(issue) and is_binary(reason) and is_list(deps) do
    reason = String.trim(reason)

    guarded("rework", fn ->
      case Keyword.get(deps, :key) do
        key when is_binary(key) and key != "" -> keyed(issue, reason, key, deps)
        _unkeyed -> issue |> run(reason, deps) |> elem(0) |> exit_marker()
      end
    end)
  end

  # `--key` makes the whole sequence at-most-once for a caller that may crash
  # and retry: the first call keeps a durable receipt and a repeat returns it
  # without queueing the reason or requesting a turn again. A failed call can
  # have queued its reason, so its receipt is returned without running again.
  defp keyed(issue, reason, key, deps) do
    attempt = fn ->
      {code, request_id} = run(issue, reason, deps)
      %{"exit" => code, "request_id" => request_id}
    end

    case KeyedReceipt.run("rework", key, {issue, reason}, attempt) do
      {:new, %{"exit" => code}} ->
        exit_marker(code)

      {:replay, %{"exit" => 0, "request_id" => request_id}} ->
        IO.puts("aiur: rework #{key} already ran for #{issue} (reason request #{request_id}); nothing queued again")
        exit_marker(0)

      {:replay, %{"exit" => code}} ->
        control_error("aiur: rework #{key} previously failed for #{issue}; inspect the ticket before using a new key")
        exit_marker(code)

      {:error, reason} ->
        control_error("aiur: rework #{key} did not run: #{KeyedReceipt.describe(reason)}")
        exit_marker(KeyedReceipt.exit_code(reason))
    end
  end

  defp run(_issue, "", _deps) do
    control_error("aiur: rework requires a nonblank --reason")
    {64, nil}
  end

  defp run(issue, reason, deps) do
    id = Keyword.get(deps, :identifier, &resolve_identifier/1).(issue)

    case Keyword.get(deps, :owner, &ReworkRoute.owner/1).(id) do
      {:error, why} -> fail(issue, "could not determine the owning host (#{inspect(why)})")
      owner -> run_for_owner(issue, id, reason, Keyword.put(deps, :owner_route, owner))
    end
  end

  defp run_for_owner(issue, id, reason, deps) do
    if match?({:managed, _, _}, deps[:owner_route]) and byte_size(message(reason)) > 40_000 do
      fail(issue, "the reason is too large to forward to the owning host")
    else
      enqueue_for_owner(issue, id, reason, deps)
    end
  end

  defp enqueue_for_owner(issue, id, reason, deps) do
    message_id = if is_binary(deps[:key]), do: "rework:" <> deps[:key], else: "rework:" <> Base.url_encode64(:crypto.strong_rand_bytes(16), padding: false)

    case deps[:owner_route] do
      {:managed, record, :local} -> queue_managed_local(issue, record, message(reason), message_id, deps)
      _ -> enqueue_with_route(issue, id, reason, message_id, deps)
    end
  end

  defp queue_managed_local(issue, record, text, message_id, deps) do
    case Keyword.get(deps, :managed_local, &ReworkForwarder.local_rework/3).(record, text, message_id) do
      {:ok, request} ->
        IO.puts("aiur: rework queued for owning host #{record.gateway_label} (epoch #{record.epoch}, request #{request})")
        {0, request}

      {:error, reason} ->
        fail(issue, "could not safely queue local rework (#{inspect(reason)})")
    end
  end

  defp enqueue_with_route(issue, id, reason, message_id, deps) do
    if deps[:owner_route] == :local, do: Keyword.get(deps, :pin, &pin/1).(id)

    # Queue on a parked worker before starting its claim; resume runs after the rework label is written.
    send_opts = [queue_when_full: true, defer_parked_wake: true, delivery_mode: :non_interrupting, persist_across_restart?: true, actor: "rework", message_id: message_id]

    target = if match?({:managed, _, _}, deps[:owner_route]), do: ExternalRework.target(id), else: id
    send = fn -> Keyword.get(deps, :send, &Aiur.AgentChat.send/3).(target, message(reason), send_opts) end
    write_state = fn -> Keyword.get(deps, :state, &TicketTransition.write_state/3).(id, "rework", writer: :executor_rework) end

    if match?({:managed, _, _}, deps[:owner_route]) do
      queue_remote(issue, send, deps)
    else
      with {:send, {:ok, request}} <- {:send, send.()},
           {:state, :ok} <- {:state, write_state.()} do
        queued(issue, id, request, deps)
      else
        {:send, {:error, reason}} -> retry_after_label(issue, id, reason, send, write_state, deps)
        {:state, {:error, reason}} -> fail(issue, "could not write agent:rework (#{inspect(reason)})")
      end
    end
  end

  defp queue_remote(issue, send, deps) do
    case send.() do
      {:ok, request} ->
        {:managed, record, :remote} = deps[:owner_route]
        IO.puts("aiur: rework queued for owning host #{record.gateway_label} (epoch #{record.epoch}, request #{request_id(request)})")
        {0, request_id(request)}

      {:error, reason} ->
        fail(issue, "could not queue the reason for its owning host (#{inspect(reason)})")
    end
  end

  # With no live worker the send starts one, and while the ticket still holds
  # its old state that start fails and nothing is queued (Open-Games #330).
  # Write rework first, then queue the reason again.
  defp retry_after_label(issue, id, reason, send, write_state, deps) when is_tuple(reason) and elem(reason, 0) in [:dispatch_failed, :redispatch_deferred] do
    with {:state, :ok} <- {:state, write_state.()},
         {:send, {:ok, request}} <- {:send, send.()} do
      queued(issue, id, request, deps)
    else
      {:state, {:error, state_reason}} -> fail(issue, "could not write agent:rework (#{inspect(state_reason)})")
      {:send, {:error, send_reason}} -> fail(issue, "agent:rework is written but the reason could not be queued (#{inspect(send_reason)})")
    end
  end

  defp retry_after_label(issue, _id, reason, _send, _write_state, _deps),
    do: fail(issue, "could not queue the reason (#{inspect(reason)})")

  defp queued(issue, id, request, deps) do
    IO.puts("aiur: ticket #{issue} is in agent:rework; its PR is unchanged and the reason is queued for the worker (request #{request_id(request)})")

    code =
      case deps[:owner_route] do
        {:managed, record, _} ->
          IO.puts("aiur: rework queued for owning host #{record.gateway_label} (epoch #{record.epoch})")
          0

        _ ->
          report_turn(issue, Keyword.get(deps, :resume, &PauseResume.resume_agent/1).(id))
      end

    {code, request_id(request)}
  end

  defp request_id(request) when is_integer(request), do: request
  defp request_id(%{item: %{id: id}}), do: id
  defp request_id(_request), do: nil

  defp message(reason) do
    "The Executor moved this ticket back to agent:rework. Keep the PR's draft or ready state unless the reason below says otherwise. " <>
      "Address this, push, then hand the ticket back:\n\n" <> reason
  end

  defp report_turn(issue, {:ok, :already_running}) do
    IO.puts("aiur: worker for #{issue} is running; it reads the reason at its next checkpoint")
    0
  end

  defp report_turn(issue, {:ok, :pending}) do
    IO.puts("aiur: resume pending for #{issue}; the rework label and reason are recorded")
    0
  end

  defp report_turn(issue, {:ok, _resumed}) do
    IO.puts("aiur: resumed worker for #{issue}")
    0
  end

  defp report_turn(issue, {:error, :globally_paused}) do
    IO.puts("aiur: dispatch is paused; rework for #{issue} remains in the durable queue")
    0
  end

  defp report_turn(issue, {:error, reason}) do
    if OverrideRecovery.capacity?(reason) do
      IO.puts("aiur: no free agent slot for #{issue}; its turn starts when one frees and reads the reason first")
      0
    else
      control_error("aiur: no worker turn started for #{issue} (#{inspect(reason)}); the rework label and reason are recorded")
      1
    end
  end

  defp fail(issue, detail) do
    control_error("aiur: rework failed for #{issue}: #{detail}")
    {1, nil}
  end

  defp resolve_identifier(issue) do
    case control_status_snapshot() do
      statuses when is_list(statuses) ->
        case Enum.find(statuses, &target_matches?(&1, issue)) do
          nil -> issue
          status -> canonical_identifier(status)
        end

      _unavailable ->
        issue
    end
  end

  defp pin(identifier) do
    server = Aiur.Project.whereis(Aiur.Orchestrator)
    if GenServer.whereis(server), do: GenServer.call(server, {:pin_rework, identifier}, 10_000), else: {:error, :unavailable}
  catch
    :exit, _reason -> {:error, :unavailable}
  end
end
