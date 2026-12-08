defmodule Aiur.Ownership.Lease do
  @moduledoc """
  The expiring machine lease on a ticket's ownership record (Beads `claim` + `heartbeat` + `reclaim`).

  The owner record names the machine (`gateway_id`, `gateway_label`) and the worker (`daemon_key`);
  the lease adds `heartbeat_at` and `lease_expires_at`. A claim grants a lease, a heartbeat extends
  it, and any machine may reclaim a lease that has expired. All functions are pure and take the
  clock as an argument, so tests drive them with a fake clock.

  The TTL is 30 minutes, renewed once half of it is left. A running owner whose renewals keep
  failing stops itself two minutes before expiry (`expiring?/3`, checked by the fence), so a
  reclaim never overlaps a live run. Beads uses 5 minutes; here every renewal
  is a GitHub ref write, so the API budget sets the cadence (deviation recorded in #8625).

  A record written before leases existed carries no `lease_expires_at`. It never expires; its
  owner upgrades it to a lease on the first heartbeat.
  """

  @ttl_seconds 30 * 60
  @fence_margin_seconds 2 * 60

  @type fields :: %{heartbeat_at: String.t(), lease_expires_at: String.t()}
  @type status :: :none | :live | :expired

  @doc "The lease TTL in seconds."
  @spec ttl_seconds() :: pos_integer()
  def ttl_seconds, do: @ttl_seconds

  @doc "Lease fields for a claim or heartbeat at `now`."
  @spec grant(DateTime.t(), pos_integer()) :: fields()
  def grant(%DateTime{} = now, ttl \\ @ttl_seconds) do
    now = DateTime.truncate(now, :second)
    %{heartbeat_at: iso(now), lease_expires_at: now |> DateTime.add(ttl, :second) |> iso()}
  end

  @doc "`:none` for a released or pre-lease record, else whether the lease is live at `now`."
  @spec status(map() | nil, DateTime.t()) :: status()
  def status(%{state: "owned", lease_expires_at: expires}, %DateTime{} = now) when is_binary(expires) do
    case DateTime.from_iso8601(expires) do
      {:ok, at, _} -> if DateTime.compare(now, at) == :lt, do: :live, else: :expired
      _ -> :none
    end
  end

  def status(_record, _now), do: :none

  @doc "True when another machine may reclaim the ticket: the lease expired."
  @spec expired?(map() | nil, DateTime.t()) :: boolean()
  def expired?(record, now), do: status(record, now) == :expired

  @doc """
  True when the owner must stop working the ticket: its lease has expired or has at most
  `margin` seconds left. The margin makes the owner stop before any other machine may reclaim.
  A released or pre-lease record is never expiring.
  """
  @spec expiring?(map() | nil, DateTime.t(), non_neg_integer()) :: boolean()
  def expiring?(record, now, margin \\ @fence_margin_seconds)

  def expiring?(%{state: "owned"} = record, %DateTime{} = now, margin) do
    case remaining_seconds(record, now) do
      nil -> false
      left -> left <= margin
    end
  end

  def expiring?(_record, _now, _margin), do: false

  @doc "True when the owner should heartbeat: no lease yet, or at most half the TTL is left."
  @spec renew_due?(map() | nil, DateTime.t(), pos_integer()) :: boolean()
  def renew_due?(record, now, ttl \\ @ttl_seconds)

  def renew_due?(%{state: "owned"} = record, %DateTime{} = now, ttl) do
    case remaining_seconds(record, now) do
      nil -> true
      left -> left <= div(ttl, 2)
    end
  end

  def renew_due?(_record, _now, _ttl), do: false

  defp remaining_seconds(%{lease_expires_at: expires}, now) when is_binary(expires) do
    case DateTime.from_iso8601(expires) do
      {:ok, at, _} -> DateTime.diff(at, now, :second)
      _ -> nil
    end
  end

  defp remaining_seconds(_record, _now), do: nil

  defp iso(at), do: DateTime.to_iso8601(at)
end
