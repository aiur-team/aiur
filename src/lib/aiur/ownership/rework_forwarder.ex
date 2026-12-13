defmodule Aiur.Ownership.ReworkForwarder do
  @moduledoc "Forwards durable rework to registered owner gateways during ownership refresh."

  require Logger

  alias Aiur.Gateway.{Placement, Registry, SnapshotTransport}
  alias Aiur.GitHub.OpenIssueSnapshot
  alias Aiur.Orchestrator
  alias Aiur.Orchestrator.OperatorMessages.ExternalRework
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.Ownership.{ExternalClaims, ExternalReworkAlerts, GitHubRef, Lease, Record, ReworkWake}

  @batch_size 16

  @doc "Queues local managed rework and its outbox receipt in one orchestrator turn."
  @spec local_rework(Record.t(), String.t(), String.t(), keyword()) :: {:ok, pos_integer()} | {:error, term()}
  def local_rework(record, text, message_id, opts \\ []) do
    server = Keyword.get_lazy(opts, :server, fn -> Aiur.Project.whereis(Orchestrator) end)

    ExternalRework.with_lock(record.repo, record.ticket, 0, fn ->
      with :ok <- current_local_owner(record.repo, record, opts),
           {:ok, id} <- ExternalRework.begin_local(server, record.ticket, text, message_id, record.epoch) do
        finish_local_rework(record, server, id, opts)
      end
    end)
  end

  defp finish_local_rework(record, server, id, opts) do
    write = Keyword.get(opts, :state_fun, &TicketTransition.write_state/3)

    with :ok <- write.(record.ticket, "rework", writer: :executor_rework),
         :ok <- current_local_owner(record.repo, record, opts),
         :ok <- ExternalRework.acknowledge(server, record.ticket, id, record.epoch) do
      case ReworkWake.resume(record.ticket, Keyword.put(opts, :server, server)) do
        :ok -> {:ok, id}
        {:error, reason} -> {:error, {reason, id}}
      end
    else
      {:error, reason} ->
        Keyword.get(opts, :uncertain_fun, &ExternalReworkAlerts.emit/4).(record.repo, record.ticket, record.epoch, id)
        {:error, {:delivery_uncertain, id, reason}}
    end
  end

  @doc "Reclaim expired or released tickets only when an undelivered rework intent needs an owner."
  @spec recover(String.t(), list(), keyword()) :: list()
  def recover(repo, entries, opts \\ []) do
    identity = Keyword.get_lazy(opts, :identity, &Aiur.Gateway.Identity.current/0)
    key = daemon_key(opts)
    server = Keyword.get_lazy(opts, :server, fn -> Aiur.Project.whereis(Orchestrator) end)
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)
    report_uncertainty(repo, entries, server, opts)
    candidates = for {ticket, {:ok, %{record: %Record{} = record}}} <- entries, record.state == "released" or Lease.expired?(record, now), do: {ticket, 0}

    with %{gateway_id: id, gateway_label: label} when is_binary(id) and is_binary(label) and is_binary(key) <- identity,
         {:ok, pending} <- ExternalRework.pending(server, candidates) do
      tickets = pending |> Enum.filter(fn {_, rows} -> Enum.any?(rows, &(is_nil(&1.ack_epoch) and is_nil(&1.prepared_epoch))) end) |> Enum.map(&elem(&1, 0)) |> Enum.take(@batch_size) |> MapSet.new()
      claimant = %{gateway_id: id, gateway_label: label, daemon_key: key, actor: %{kind: "daemon", id: key}, reason: "reclaim"}
      placement = Keyword.get(opts, :placement_fun, &placement/2)
      github = Keyword.take(opts, [:request_fun, :token, :now, :sleep_fun])

      Enum.map(entries, &recover_entry(&1, tickets, repo, claimant, now, github, placement))
    else
      _ -> entries
    end
  end

  defp report_uncertainty(repo, entries, server, opts) do
    records = for {ticket, {:ok, %{record: %Record{} = record}}} <- entries, do: {ticket, record}
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)

    with {:ok, pending} <- ExternalRework.pending(server, Enum.map(records, fn {ticket, _} -> {ticket, 0} end)) do
      alert = Keyword.get(opts, :uncertain_fun, &ExternalReworkAlerts.emit/4)

      for {ticket, record} <- records,
          item <- Map.get(pending, ticket, []),
          ExternalRework.uncertain?(item, record.epoch, record.state == "released" or Lease.expired?(record, now)),
          do: alert.(repo, ticket, record.epoch, item.id)
    end

    :ok
  end

  defp recover_entry({ticket, {:ok, observed}} = entry, tickets, repo, claimant, now, github, placement) do
    if MapSet.member?(tickets, ticket) and placement.(repo, ticket) == :unchanged do
      case recover_one(repo, ticket, claimant, now, github) do
        {:won, record} -> {ticket, {:ok, %{observed | record: record}}}
        {:lost, record} -> {ticket, {:ok, %{observed | record: record}}}
        {:unknown, reason} -> {ticket, {:unknown, reason}}
      end
    else
      entry
    end
  end

  defp recover_entry(entry, _tickets, _repo, _claimant, _now, _github, _placement), do: entry

  defp recover_one(repo, ticket, claimant, now, opts) do
    with {:ok, %{record: record} = observed} <- GitHubRef.read(repo, ticket, opts),
         :ok <- ExternalClaims.matching_record(record, repo, ticket) do
      recover_observed(repo, ticket, observed, claimant, now, opts)
    else
      {:error, reason} -> {:unknown, reason}
      {:unknown, _} = unknown -> unknown
    end
  end

  defp recover_observed(repo, ticket, %{record: %Record{state: "owned"} = record} = observed, claimant, now, opts) do
    if Lease.expired?(record, now), do: GitHubRef.reclaim(repo, ticket, observed, claimant, opts), else: {:lost, record}
  end

  defp recover_observed(repo, ticket, observed, claimant, _now, opts), do: GitHubRef.place(repo, ticket, observed, claimant, opts)

  defp placement(repo, ticket) do
    with [owner, name] <- String.split(repo, "/", parts: 2),
         {:ok, labels, _} <- OpenIssueSnapshot.fetch_labels(owner, name, 60_000),
         %{labels: issue_labels} when is_list(issue_labels) <- Map.get(labels, ticket) do
      Placement.check(%{labels: issue_labels}, [])
    else
      _ -> {:hold, :issue_labels_unavailable}
    end
  end

  @spec run(String.t(), list(), keyword()) :: :ok
  def run(repo, entries, opts \\ []) do
    identity = Keyword.get_lazy(opts, :identity, &Aiur.Gateway.Identity.current/0)
    daemon_key = daemon_key(opts)
    server = Keyword.get_lazy(opts, :server, fn -> Aiur.Project.whereis(Orchestrator) end)
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)
    registry = Keyword.get(opts, :registry_fun, &Registry.get/0)

    with %{gateway_id: source_id} when is_binary(source_id) <- identity,
         peers = peers(registry),
         targets = targets(entries, peers, {source_id, daemon_key}, now),
         {:ok, pending} <- ExternalRework.pending(server, Enum.map(targets, fn {record, _} -> {record.ticket, record.epoch} end)) do
      targets
      |> Enum.flat_map(fn {record, peer} -> Enum.map(Map.get(pending, record.ticket, []), &{record, peer, &1}) end)
      |> Enum.shuffle()
      |> Enum.take(@batch_size)
      |> Task.async_stream(&forward(repo, {source_id, daemon_key}, server, &1, opts), max_concurrency: 4, timeout: 8_000, on_timeout: :kill_task)
      |> Enum.each(fn
        {:ok, _} -> :ok
        {:exit, reason} -> Logger.warning("Rework forwarding task failed: #{inspect(reason)}")
      end)
    else
      _ -> :ok
    end

    :ok
  end

  defp daemon_key(opts) do
    Keyword.get_lazy(opts, :daemon_key, fn ->
      case Aiur.Identity.instance_key() do
        {:ok, key} -> key
        _ -> nil
      end
    end)
  end

  defp peers(registry) do
    case registry.() do
      {:ok, %{instances: peers, last_error: nil}} -> peers
      _ -> %{}
    end
  end

  defp targets(entries, peers, identity, now) do
    for {_ticket, {:ok, %{record: %Record{state: "owned"} = record}}} <- entries,
        not ExternalClaims.external?(record),
        not Lease.expired?(record, now),
        peer <- destinations(record, peers, identity),
        do: {record, peer}
  end

  defp destinations(record, _peers, {id, key}) when is_binary(key) and {record.gateway_id, record.daemon_key} == {id, key}, do: [:local]

  defp destinations(record, peers, _identity) do
    for {_name, %{"gateway_id" => id} = peer} <- peers,
        id == record.gateway_id,
        is_nil(peer["instance_key"]) or peer["instance_key"] == record.daemon_key,
        do: peer
  end

  defp forward(repo, identity, server, {record, peer, %{id: id, message_id: message_id} = item}, opts) when is_binary(message_id) do
    ExternalRework.with_lock(repo, record.ticket, id, fn -> forward_locked(repo, identity, server, record, peer, item, opts) end)
  end

  defp forward(repo, _source_id, _server, {record, _peer, _item}, _opts) do
    Logger.warning("Rework for #{repo}##{record.ticket} has no message id; it remains queued")
  end

  defp forward_locked(repo, identity, server, record, peer, %{id: id, text: text, message_id: message_id, generation: generation}, opts) do
    digest = :crypto.hash(:sha256, :erlang.term_to_binary({identity, repo, record.ticket, message_id, generation})) |> Base.encode16(case: :lower)
    message_key = "rework-" <> digest
    key = message_key <> "-" <> Integer.to_string(record.epoch)

    kind = if peer == :local, do: :local, else: :remote

    with :ok <- ExternalRework.prepare(server, record.ticket, id, record.epoch, generation, kind) do
      result = deliver(peer, repo, record, text, {key, message_key}, id, server, opts)
      result = confirm_delivery(result, peer, repo, record, opts)
      finish_delivery(result, peer, repo, server, record, id, generation, opts)
    end
  end

  defp confirm_delivery(:ok, :local, repo, record, opts), do: current_local_owner(repo, record, opts)
  defp confirm_delivery(result, _peer, _repo, _record, _opts), do: result

  defp finish_delivery(result, peer, repo, server, record, id, generation, opts) do
    case result do
      :ok ->
        ack = Keyword.get(opts, :ack_fun, &ExternalRework.acknowledge/5)

        case ack.(server, record.ticket, id, record.epoch, generation) do
          :ok ->
            _ = Keyword.get(opts, :resolved_fun, &ExternalReworkAlerts.resolve/3).(repo, record.ticket, id)
            resume_delivery(peer, server, record, opts)

          {:error, reason} ->
            Logger.warning("Could not persist forwarded rework receipt for #{repo}##{record.ticket}: #{inspect(reason)}")
        end

      {:error, :delivery_uncertain} ->
        Keyword.get(opts, :uncertain_fun, &ExternalReworkAlerts.emit/4).(repo, record.ticket, record.epoch, id)

      {:error, reason} ->
        Keyword.get(opts, :uncertain_fun, &ExternalReworkAlerts.emit/4).(repo, record.ticket, record.epoch, id)
        Logger.debug("Rework for #{repo}##{record.ticket} remains queued: #{inspect(reason)}")
    end
  end

  defp resume_delivery(:local, server, record, opts), do: ReworkWake.resume(record.ticket, Keyword.put(opts, :server, server))
  defp resume_delivery(_peer, _server, _record, _opts), do: :ok

  defp deliver(:local, repo, record, text, {_key, message_key}, id, server, opts) do
    payload = %{
      kind: :text,
      body: text,
      actor: "rework",
      message_id: "remote-rework:" <> message_key,
      delivery_mode: :non_interrupting,
      persist_across_restart?: true,
      defer_parked_wake: true,
      capacity_exempt_external_rework_id: id
    }

    write = Keyword.get(opts, :state_fun, &TicketTransition.write_state/3)
    send = Keyword.get(opts, :local_send_fun, &Orchestrator.send_operator_message/3)

    with :ok <- current_local_owner(repo, record, opts),
         :ok <- GenServer.call(server, {:pin_rework, record.ticket}, 5_000),
         {:ok, _} <- send.(server, record.ticket, payload),
         do: write.(record.ticket, "rework", writer: :executor_rework)
  catch
    :exit, _ -> {:error, :orchestrator_unavailable}
  end

  defp deliver(peer, repo, record, text, {key, message_key}, _id, _server, opts) do
    send = Keyword.get(opts, :control_fun, &SnapshotTransport.control/2)
    send.(peer, expression(repo, record, text, key, message_key))
  end

  defp current_local_owner(repo, record, opts) do
    identity = Keyword.get_lazy(opts, :identity, &Aiur.Gateway.Identity.current/0)
    read = Keyword.get(opts, :read_fun, &GitHubRef.read/3)
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)
    github = Keyword.take(opts, [:request_fun, :token, :now, :sleep_fun])

    with %{gateway_id: id} <- identity,
         key when is_binary(key) <- daemon_key(opts),
         true <- {id, key} == {record.gateway_id, record.daemon_key},
         {:ok, %{record: %Record{state: "owned"} = current}} <- read.(repo, record.ticket, github),
         :ok <- ExternalClaims.matching_record(current, repo, record.ticket),
         true <- {current.gateway_id, current.daemon_key, current.epoch} == {id, key, record.epoch} and not Lease.expired?(current, now) do
      :ok
    else
      {:unknown, reason} -> {:error, {:ownership_unknown, reason}}
      {:error, _} = error -> error
      _ -> {:error, :not_owner}
    end
  end

  defp expression(repo, record, text, key, message_key) do
    "Aiur.AgentControlCLI.receive_remote_rework([ticket: \"#{record.ticket}\", epoch: #{record.epoch}, " <>
      "text: Base.decode64!(\"#{Base.encode64(text)}\"), key: \"#{key}\", message_key: \"#{message_key}\", project: Base.decode64!(\"#{Base.encode64(repo)}\")])"
  end
end
