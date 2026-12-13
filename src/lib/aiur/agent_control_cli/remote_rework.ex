defmodule Aiur.Ownership.RemoteRework do
  @moduledoc "Accepts forwarded rework only for the current local ownership epoch."

  alias Aiur.ControlCall.KeyedReceipt
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.Ownership
  alias Aiur.Ownership.{ExternalClaims, GitHubRef, Lease, Record, ReworkWake}

  @spec receive_message(keyword()) :: {:ok, term()} | {:error, term()}
  def receive_message(opts) do
    repo = Keyword.get_lazy(opts, :repo, &GitHubConfig.repo/0)
    read = Keyword.get(opts, :read_fun, &GitHubRef.read/3)
    identity = Keyword.get_lazy(opts, :identity, &identity/0)
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)

    with true <- Keyword.get_lazy(opts, :ownership_enabled, &Ownership.enabled?/0) || {:error, :ownership_disabled},
         true <- is_binary(repo) || {:error, :no_repository},
         true <- valid?(opts) || {:error, :invalid_request},
         {:ok, %{record: %Record{state: "owned"} = record}} <- read.(repo, opts[:ticket], []),
         :ok <- ExternalClaims.matching_record(record, repo, opts[:ticket]),
         true <- ({record.gateway_id, record.daemon_key} == identity and record.epoch == opts[:epoch] and not Lease.expired?(record, now)) || {:error, :not_owner} do
      deliver(repo, record, opts)
    else
      {:unknown, reason} -> {:error, {:ownership_unknown, reason}}
      {:error, _} = error -> error
      _ -> {:error, :not_owner}
    end
  end

  defp deliver(repo, record, opts) do
    send = Keyword.get(opts, :send_fun, &Aiur.AgentChat.send/3)
    pin = Keyword.get(opts, :pin_fun, &pin/1)
    write = Keyword.get(opts, :state_fun, &TicketTransition.write_state/3)

    attempt = fn ->
      with :ok <- pin.(opts[:ticket]),
           {:ok, id} <-
             send.(opts[:ticket], opts[:text],
               actor: "rework",
               message_id: "remote-rework:" <> opts[:message_key],
               delivery_mode: :non_interrupting,
               persist_across_restart?: true,
               defer_parked_wake: true
             ),
           :ok <- write.(opts[:ticket], "rework", writer: :executor_rework),
           :ok <- still_owned(repo, record, opts),
           :ok <- ReworkWake.resume(opts[:ticket], opts) do
        %{"ok" => true, "id" => id}
      else
        {:error, reason} -> %{"ok" => false, "reason" => inspect(reason)}
      end
    end

    case KeyedReceipt.run("remote-rework", opts[:key], {repo, opts[:ticket], opts[:epoch], opts[:text]}, attempt) do
      {:new, receipt} -> result(receipt)
      {:replay, %{"ok" => true} = receipt} -> result(receipt)
      {:replay, _failed} -> {:error, :delivery_uncertain}
      {:error, :outcome_unknown} -> {:error, :delivery_uncertain}
      {:error, reason} -> {:error, {:receipt, reason}}
    end
  end

  defp still_owned(repo, record, opts) do
    read = Keyword.get(opts, :read_fun, &GitHubRef.read/3)
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)

    case read.(repo, record.ticket, []) do
      {:ok, %{record: %Record{state: "owned"} = current}} ->
        if ExternalClaims.matching_record(current, repo, record.ticket) == :ok and
             {current.gateway_id, current.daemon_key, current.epoch} == {record.gateway_id, record.daemon_key, record.epoch} and not Lease.expired?(current, now),
           do: :ok,
           else: {:error, :not_owner}

      _ ->
        {:error, :ownership_unknown}
    end
  end

  defp result(%{"ok" => true, "id" => id}), do: {:ok, id}
  defp result(%{"ok" => false, "reason" => reason}), do: {:error, {:queue_failed, reason}}

  defp valid?(opts) do
    is_binary(opts[:ticket]) and Regex.match?(~r/\A[1-9][0-9]{0,9}\z/, opts[:ticket]) and
      is_integer(opts[:epoch]) and opts[:epoch] > 0 and valid_text?(opts[:text]) and valid_key?(opts[:key]) and valid_key?(opts[:message_key])
  end

  defp valid_text?(text), do: is_binary(text) and String.valid?(text) and String.length(text) in 1..8_000
  defp valid_key?(key), do: is_binary(key) and Regex.match?(~r/\A[A-Za-z0-9._:-]{1,128}\z/, key)

  defp pin(identifier) do
    server = Aiur.Project.whereis(Aiur.Orchestrator)
    GenServer.call(server, {:pin_rework, identifier}, 10_000)
  catch
    :exit, _ -> {:error, :orchestrator_unavailable}
  end

  defp identity do
    case {Aiur.Gateway.Identity.current(), Aiur.Identity.instance_key()} do
      {%{gateway_id: id}, {:ok, key}} -> {id, key}
      _ -> nil
    end
  end
end
