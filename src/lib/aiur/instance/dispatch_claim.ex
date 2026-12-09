defmodule Aiur.Instance.DispatchClaim do
  @moduledoc "Atomically gates workspace dispatch on the shared ticket lease."

  alias Aiur.Instance.LeaseStore

  @doc false
  @spec call(term(), (-> term()), keyword()) ::
          {:ok, :disabled | :acquired | :degraded, term()} | {:error, term()}
  def call(ticket_key, dispatch_fun, opts \\ [])
      when is_function(dispatch_fun, 0) do
    with {:ok, status} <- acquire(ticket_key, opts), do: {:ok, status, dispatch_fun.()}
  rescue
    error -> {:error, {:shared_lease_unavailable, error}}
  end

  @spec acquire(term(), keyword()) :: {:ok, :disabled | :acquired | :degraded} | {:error, term()}
  def acquire(ticket_key, opts) do
    claim_fun = Keyword.get(opts, :claim_fun, &LeaseStore.claim/1)
    # Under durable ownership the lease is an optimisation: a store outage must not hold dispatch.
    degrade? = Keyword.get(opts, :degrade_on_store_error, false)

    case claim_fun.(ticket_key) do
      :disabled -> {:ok, :disabled}
      :acquired -> {:ok, :acquired}
      :held -> {:error, :shared_lease_held}
      {:error, _reason} when degrade? -> {:ok, :degraded}
      {:error, reason} -> {:error, {:shared_lease_unavailable, reason}}
    end
  rescue
    error -> {:error, {:shared_lease_unavailable, error}}
  end
end
