defmodule Aiur.Ownership.ExternalClaims do
  @moduledoc """
  Claims made by external lanes use the same compare-and-set refs as gateway workers.
  The caller must heartbeat its own claim and stop when it cannot renew it.
  """

  alias Aiur.Ownership.{GitHubRef, Lease, Record}
  require Logger

  @actor_prefix "external:"

  @spec claim(String.t(), String.t(), String.t(), keyword()) :: GitHubRef.outcome()
  def claim(repo, ticket, host, opts \\ []) do
    with :ok <- validate_host(host),
         {:ok, observed} <- GitHubRef.read(repo, ticket, opts),
         :ok <- matching_record(observed.record, repo, ticket) do
      # Distinct attempts must never create the same content-addressed commit.
      claimant = Map.put(identity(host), :note, "claim:" <> Base.url_encode64(:crypto.strong_rand_bytes(16), padding: false))

      case observed.record do
        nil -> GitHubRef.place(repo, ticket, observed, claimant, opts)
        %Record{state: "released"} -> GitHubRef.place(repo, ticket, observed, claimant, opts)
        %Record{} = previous -> reclaim(repo, ticket, observed, previous, claimant, opts)
      end
    else
      {:error, reason} -> {:unknown, reason}
      {:unknown, _} = unknown -> unknown
    end
  end

  @spec heartbeat(String.t(), String.t(), String.t(), pos_integer(), keyword()) :: GitHubRef.outcome()
  def heartbeat(repo, ticket, host, epoch, opts \\ []) do
    with {:ok, observed} <- owned(repo, ticket, host, epoch, opts) do
      GitHubRef.heartbeat(repo, ticket, observed, opts)
    end
  end

  @spec release(String.t(), String.t(), String.t(), pos_integer(), keyword()) :: GitHubRef.outcome()
  def release(repo, ticket, host, epoch, opts \\ []) do
    with {:ok, observed} <- owned(repo, ticket, host, epoch, opts) do
      GitHubRef.release(repo, ticket, observed, opts)
    end
  end

  @doc "Release expired external claims observed in an ownership listing."
  @spec expire(String.t(), list(), keyword()) :: list()
  def expire(repo, entries, opts \\ []) do
    Enum.map(entries, fn
      {ticket, {:ok, %{record: %Record{} = record}}} = entry ->
        cond do
          matching_record(record, repo, ticket) != :ok -> {ticket, {:unknown, :record_identity_mismatch}}
          external?(record) and Lease.expired?(record, now(opts)) -> expire_one(repo, ticket, opts)
          true -> entry
        end

      entry ->
        entry
    end)
  end

  @spec external?(Record.t()) :: boolean()
  def external?(%Record{actor: %{kind: "executor", id: @actor_prefix <> _}}), do: true
  def external?(_record), do: false

  @doc "Checks that a ref's record names the repository and ticket requested."
  @spec matching_record(Record.t() | nil, String.t(), String.t()) :: :ok | {:error, :record_identity_mismatch}
  def matching_record(nil, _repo, _ticket), do: :ok

  def matching_record(%Record{repo: repo, ticket: ticket}, requested_repo, ticket) do
    if String.downcase(repo) == String.downcase(requested_repo), do: :ok, else: {:error, :record_identity_mismatch}
  end

  def matching_record(_record, _repo, _ticket), do: {:error, :record_identity_mismatch}

  @spec age_seconds(Record.t(), DateTime.t()) :: non_neg_integer() | nil
  def age_seconds(%Record{heartbeat_at: heartbeat}, now) when is_binary(heartbeat) do
    case DateTime.from_iso8601(heartbeat) do
      {:ok, at, _} -> max(DateTime.diff(now, at, :second), 0)
      _ -> nil
    end
  end

  def age_seconds(_record, _now), do: nil

  defp owned(repo, ticket, host, epoch, opts) do
    with :ok <- validate_host(host),
         {:ok, %{record: record} = observed} <- GitHubRef.read(repo, ticket, opts),
         :ok <- matching_record(record, repo, ticket) do
      check_owner(observed, identity(host), epoch, now(opts))
    else
      {:error, reason} -> {:unknown, reason}
      {:unknown, _} = unknown -> unknown
    end
  end

  defp check_owner(%{record: %Record{state: "owned", gateway_id: id, daemon_key: key, epoch: epoch} = record} = observed, %{gateway_id: id, daemon_key: key}, epoch, now) do
    if Lease.expired?(record, now), do: {:lost, record}, else: {:ok, observed}
  end

  defp check_owner(%{record: %Record{} = record}, _identity, _epoch, _now), do: {:lost, record}
  defp check_owner(%{record: nil}, _identity, _epoch, _now), do: {:unknown, :unowned}

  defp reclaim(repo, ticket, observed, previous, claimant, opts) do
    case GitHubRef.reclaim(repo, ticket, observed, claimant, opts) do
      {:won, _record} = result ->
        if external?(previous), do: alert_expired(previous, opts)
        result

      result ->
        result
    end
  end

  # Listings do not carry a repository id; re-read before the compare-and-set.
  defp expire_one(repo, ticket, opts) do
    case GitHubRef.read(repo, ticket, opts) do
      {:ok, %{record: %Record{} = record} = observed} ->
        cond do
          matching_record(record, repo, ticket) != :ok -> {ticket, {:unknown, :record_identity_mismatch}}
          external?(record) and Lease.expired?(record, now(opts)) -> release_expired(repo, ticket, observed, opts)
          true -> {ticket, {:ok, observed}}
        end

      {:ok, %{record: nil} = observed} ->
        {ticket, {:ok, observed}}

      {:unknown, reason} ->
        {ticket, {:unknown, {:expiry_read_failed, reason}}}
    end
  end

  defp release_expired(repo, ticket, %{record: record} = observed, opts) do
    case GitHubRef.release(repo, ticket, observed, opts) do
      {:won, released} ->
        alert_expired(record, opts)
        {ticket, {:ok, %{observed | record: released}}}

      {:lost, current} ->
        if matching_record(current, repo, ticket) == :ok,
          do: {ticket, {:ok, %{observed | record: current}}},
          else: {ticket, {:unknown, :record_identity_mismatch}}

      {:unknown, reason} ->
        {ticket, {:unknown, {:expiry_release_failed, reason}}}
    end
  end

  defp identity(host) do
    <<id::binary-size(16), _::binary>> = :crypto.hash(:sha256, "aiur-external-host:" <> host)

    %{
      gateway_id: Base.encode32(id, case: :lower, padding: false),
      gateway_label: host,
      daemon_key: host,
      actor: %{kind: "executor", id: @actor_prefix <> host},
      reason: "dispatch"
    }
  end

  defp validate_host(host) when is_binary(host) do
    if Regex.match?(~r/\A[A-Za-z0-9_-]{1,64}\z/, host), do: :ok, else: {:error, :invalid_host}
  end

  defp validate_host(_host), do: {:error, :invalid_host}

  @doc "Reports the external lease that was successfully released or reclaimed."
  @spec alert_expired(Record.t(), keyword()) :: term()
  def alert_expired(record, opts \\ []) do
    Keyword.get(opts, :external_claim_alert_fun, &emit_expired/1).(record)
  end

  defp emit_expired(record) do
    case Aiur.Alerts.emit_system("system.ownership.external_claim_expired",
           message: "Claim for #{record.repo}##{record.ticket} by #{record.gateway_label} expired after its last heartbeat #{record.heartbeat_at}.",
           issue: record.ticket,
           dedup_key: {:external_claim_expired, record.repo, record.ticket, record.epoch},
           needs_attention: true,
           severity: "warning"
         ) do
      :ok -> :ok
      {:error, reason} -> Logger.warning("Expired external claim alert failed for #{record.repo}##{record.ticket}: #{inspect(reason)}")
    end
  end

  defp now(opts), do: Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)
end
