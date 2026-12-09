defmodule Aiur.Workspace.Ownership do
  @moduledoc """
  Public lease API for one workspace generation.

  The guardian owns registry lifetime and containment; this module deliberately
  stays thin so callers cannot bypass generation checks or release ordering.
  """

  alias Aiur.Handoff.Protection
  alias Aiur.Workspace.Layout
  alias Aiur.Workspace.Ownership.{Guardian, Store, Waiter}

  @registry Aiur.Workspace.Ownership.Registry
  @guardian_call_timeout 5_000
  # Leave room for a guardian to relay the store's own five-second timeout.
  @guardian_setup_call_timeout 6_000

  @type phase :: :provisioning | :active | :reaping | :released
  @type lease :: %{
          optional(:retained_since) => String.t() | nil,
          optional(:retained_cause) => String.t() | nil,
          ticket: String.t(),
          generation: pos_integer(),
          owner_id: String.t(),
          phase: phase(),
          guardian: pid()
        }
  @type registry :: pid() | atom()
  @type setup_error :: :workspace_ownership_lost | {:workspace_ownership_unavailable, term()}

  @spec claim(String.t(), registry()) ::
          {:ok, lease()}
          | {:error, {:workspace_owned, {:ok, lease()} | :none}}
          | {:error, {:workspace_ownership_unavailable, term()}}
  def claim(ticket, registry \\ @registry), do: claim(ticket, registry, [])

  @doc false
  @spec claim(String.t(), registry(), keyword()) ::
          {:ok, lease()}
          | {:error, {:workspace_owned, {:ok, lease()} | :none}}
          | {:error, {:workspace_ownership_unavailable, term()}}
  def claim(ticket, registry, opts) when is_binary(ticket) and is_list(opts) do
    store = Keyword.get(opts, :store, Store)

    case current(ticket, registry) do
      {:ok, _lease} = owner ->
        {:error, {:workspace_owned, owner}}

      :none ->
        claim_after_receipt_check(ticket, registry, store, Keyword.put(opts, :store, store))
    end
  end

  defp claim_after_receipt_check(ticket, registry, store, opts) do
    case Store.get(ticket, store) do
      {:ok, nil} ->
        start_guardian(ticket, registry, opts)

      {:ok, receipt} ->
        _ = Guardian.restore(receipt, registry, Keyword.put(opts, :verify_receipt, true))
        {:error, {:workspace_owned, current(ticket, registry)}}

      {:error, reason} ->
        {:error, {:workspace_ownership_unavailable, reason}}
    end
  end

  defp start_guardian(ticket, registry, opts) do
    generation = System.unique_integer([:positive, :monotonic])
    guardian = Guardian.start(self(), ticket, generation, registry, Keyword.put(opts, :fresh_claim, true))

    receive do
      {:workspace_guardian_claimed, ^guardian, result} -> result
    after
      @guardian_setup_call_timeout ->
        # A store write can still commit after this deadline. Let the guardian
        # finish it and clean up the same generation.
        send(guardian, {:workspace_guardian_abandon, generation})
        {:error, {:workspace_ownership_unavailable, :claim_timeout}}
    end
  end

  @spec activate(lease(), registry()) :: {:ok, lease()} | {:error, setup_error()}
  def activate(lease, registry \\ @registry)
  def activate(%{guardian: guardian, generation: generation}, _registry) when is_pid(guardian), do: call(guardian, {:activate, generation}, @guardian_setup_call_timeout)
  def activate(_lease, _registry), do: {:error, :workspace_ownership_lost}

  @doc false
  @spec expect_provider(lease() | nil, :local | :remote | :unknown) :: :ok | {:error, setup_error()}
  def expect_provider(lease, scope \\ :unknown)

  def expect_provider(%{guardian: guardian, generation: generation}, scope)
      when is_pid(guardian) and scope in [:local, :remote, :unknown],
      do: call(guardian, {:expect_provider, generation, scope}, @guardian_setup_call_timeout)

  def expect_provider(_lease, _scope), do: {:error, :workspace_ownership_lost}

  @doc false
  @spec cancel_provider_expectation(lease() | nil) :: :ok | {:error, :workspace_ownership_lost}
  def cancel_provider_expectation(%{guardian: guardian, generation: generation}) when is_pid(guardian),
    do: call(guardian, {:cancel_provider_expectation, generation})

  def cancel_provider_expectation(_lease), do: {:error, :workspace_ownership_lost}

  @doc false
  @spec track_provider(lease() | nil, map()) :: :ok | {:error, :workspace_ownership_lost}
  def track_provider(%{guardian: guardian, generation: generation}, provider) when is_pid(guardian) and is_map(provider),
    do: call(guardian, {:track_provider, generation, provider})

  def track_provider(nil, _provider), do: {:error, :workspace_ownership_lost}
  def track_provider(_lease, _provider), do: {:error, :workspace_ownership_lost}

  @doc false
  @spec mark_provider_cleanup_unknown(lease() | nil) :: :ok | {:error, :workspace_ownership_lost}
  def mark_provider_cleanup_unknown(%{guardian: guardian, generation: generation}) when is_pid(guardian),
    do: call(guardian, {:mark_provider_cleanup_unknown, generation})

  def mark_provider_cleanup_unknown(nil), do: {:error, :workspace_ownership_lost}
  def mark_provider_cleanup_unknown(_lease), do: {:error, :workspace_ownership_lost}

  @doc false
  @spec mark_provider_cleanup_succeeded(lease() | nil) :: :ok | {:error, :workspace_ownership_lost}
  def mark_provider_cleanup_succeeded(%{guardian: guardian, generation: generation}) when is_pid(guardian),
    do: call(guardian, {:mark_provider_cleanup_succeeded, generation})

  def mark_provider_cleanup_succeeded(nil), do: {:error, :workspace_ownership_lost}
  def mark_provider_cleanup_succeeded(_lease), do: {:error, :workspace_ownership_lost}

  @spec track_process_group(lease() | nil, integer()) :: :ok | {:error, :workspace_ownership_lost}
  def track_process_group(lease, process_group_id) when is_integer(process_group_id) and process_group_id > 0,
    do: track_provider(lease, %{process_group_id: process_group_id})

  def track_process_group(nil, _process_group_id), do: {:error, :workspace_ownership_lost}
  def track_process_group(_lease, _process_group_id), do: {:error, :workspace_ownership_lost}

  @doc false
  @spec acquire_host_lock(lease(), String.t() | nil) :: :ok | {:error, term()}
  def acquire_host_lock(_lease, worker_host) when is_binary(worker_host), do: :ok

  def acquire_host_lock(%{guardian: guardian, generation: generation, ticket: ticket}, nil) do
    case Layout.workspace_path_for_issue(Layout.safe_identifier(ticket), nil) do
      {:ok, workspace} -> call(guardian, {:acquire_host_lock, generation, workspace}, @guardian_setup_call_timeout)
      {:error, reason} -> {:error, {:workspace_lock_unavailable, reason}}
    end
  end

  @doc false
  @spec track_host_lock(lease() | nil, map()) :: :ok | {:error, setup_error()}
  def track_host_lock(%{guardian: guardian, generation: generation}, lock) when is_pid(guardian) and is_map(lock),
    do: call(guardian, {:track_host_lock, generation, lock}, @guardian_setup_call_timeout)

  def track_host_lock(_lease, _lock), do: {:error, :workspace_ownership_lost}

  @spec release(lease(), registry()) :: :ok | {:error, :release_timeout}
  def release(lease, registry \\ @registry)
  def release(%{guardian: guardian, generation: generation}, _registry) when is_pid(guardian), do: call(guardian, {:release, generation})
  def release(_lease, _registry), do: :ok

  @doc false
  @spec release_and_wait(lease()) :: {:ok, lease()} | {:error, :workspace_ownership_lost}
  def release_and_wait(%{guardian: guardian, generation: generation}) when is_pid(guardian),
    do: call(guardian, {:release_and_wait, generation})

  def release_and_wait(_lease), do: {:error, :workspace_ownership_lost}

  @doc false
  @spec wait_for_release(String.t(), pid(), registry()) ::
          {:waiting, pid(), pos_integer()} | :available
  def wait_for_release(ticket, recipient, registry \\ @registry) when is_binary(ticket) and is_pid(recipient),
    do: Waiter.wait(ticket, recipient, registry)

  @doc """
  Lists every lease currently registered in `registry`.

  The registry is local to this VM, so every entry belongs to this daemon's
  session owner.
  """
  @spec leases(registry()) :: [lease()]
  def leases(registry \\ @registry),
    do: Registry.select(registry, [{{:"$1", :_, :"$2"}, [{:is_binary, :"$1"}], [:"$2"]}])

  @type holder_entry :: %{ticket: String.t(), generation: pos_integer(), owner: pid(), holder: map()}

  @doc """
  Lists the live owner and claim metadata of every claimed generation.

  This is a registry (ETS) read and never calls a guardian. A guardian drops
  its entry as soon as its owner dies, so an entry means the owner was alive
  when the entry was last read; callers still check `Process.alive?/1`.
  """
  @spec holders(registry()) :: [holder_entry()]
  def holders(registry \\ @registry) do
    registry
    |> Registry.select([{{{:holder, :"$1"}, :_, :"$2"}, [], [{{:"$1", :"$2"}}]}])
    |> Enum.map(fn {ticket, entry} -> Map.put(entry, :ticket, ticket) end)
  end

  @doc """
  Returns the live owner and claim metadata of `lease`, read from the registry.

  Returns `{:error, :workspace_ownership_lost}` when the owner is dead or the
  registered generation is not the one in `lease`.
  """
  @spec holder(lease() | nil, registry()) :: {:ok, %{owner: pid(), holder: map()}} | {:error, :workspace_ownership_lost}
  def holder(lease, registry \\ @registry)

  def holder(%{ticket: ticket, generation: generation}, registry) when is_binary(ticket) do
    case Registry.lookup(registry, Guardian.holder_key(ticket)) do
      [{_guardian, %{generation: ^generation, owner: owner, holder: holder}}] -> {:ok, %{owner: owner, holder: holder}}
      _other -> {:error, :workspace_ownership_lost}
    end
  end

  def holder(_lease, _registry), do: {:error, :workspace_ownership_lost}

  @spec current(String.t(), registry()) :: {:ok, lease()} | :none
  def current(ticket, registry \\ @registry) when is_binary(ticket) do
    case Registry.lookup(registry, ticket) do
      [{_guardian, lease}] -> {:ok, lease}
      [] -> :none
    end
  end

  @spec active?(String.t(), registry()) :: boolean()
  def active?(ticket, registry \\ @registry), do: match?({:ok, %{phase: :active}}, current(ticket, registry))

  @doc false
  @spec protected?(String.t(), registry()) :: boolean()
  def protected?(ticket, registry \\ @registry),
    do: match?({:ok, %{phase: phase}} when phase in [:active, :reaping], current(ticket, registry))

  @spec telemetry_metadata(lease()) :: map()
  def telemetry_metadata(%{owner_id: owner_id, generation: generation, phase: phase}),
    do: %{workspace_owner: owner_id, workspace_generation: generation, workspace_phase: phase}

  @doc """
  Releases a held workspace if independent provider-exit proof is available.

  Only releases the requested generation when the workspace is held with proof
  that the provider is definitely gone (e.g., host reboot after provider was
  expected). Returns `:not_found` if no lease exists,
  `:not_held_for_reaping` if a lease is live, `:cannot_release_without_proof`
  if the hold lacks independent exit proof, or `:ok` on successful release.

  This is a narrow, audited recovery path for operator-driven recovery when
  the workspace hold cannot self-clear but independent evidence proves the
  provider is gone.
  """
  @spec release_if_held_with_exit_proof(String.t(), pos_integer(), registry()) ::
          :ok | :not_found | :not_held_for_reaping | {:error, term()}
  def release_if_held_with_exit_proof(ticket, generation, registry \\ @registry)
      when is_binary(ticket) and is_integer(generation) and generation > 0 do
    case recover_hold(ticket, generation, nil, registry) do
      {:ok, _proof} -> :ok
      result -> result
    end
  end

  @doc false
  @spec recover_hold(String.t(), pos_integer(), GenServer.server() | nil, registry()) ::
          {:ok, atom()} | :not_found | :not_held_for_reaping | {:error, term()}
  def recover_hold(ticket, generation, orchestrator, registry \\ @registry) do
    if Protection.protected_anywhere?(ticket) do
      :not_held_for_reaping
    else
      recover_unprotected_hold(ticket, generation, orchestrator, registry)
    end
  end

  defp recover_unprotected_hold(ticket, generation, orchestrator, registry) do
    case recovery_lease(ticket, generation, registry) do
      {:ok, %{generation: ^generation, phase: :reaping, guardian: guardian}} ->
        call(guardian, {:recover_hold, generation, orchestrator_idle?(orchestrator, ticket)})

      {:ok, %{generation: ^generation}} ->
        :not_held_for_reaping

      {:ok, _replacement} ->
        {:error, :generation_mismatch}

      :none ->
        :not_found

      {:error, _reason} = error ->
        error
    end
  end

  # The orchestrator can be waiting for this guardian. Ask from the recovery caller.
  defp orchestrator_idle?(nil, _ticket), do: false

  defp orchestrator_idle?(orchestrator, ticket) do
    GenServer.call(orchestrator, {:workspace_running?, ticket}, 1_000) == false
  catch
    :exit, _ -> false
  end

  defp recovery_lease(ticket, generation, registry) do
    case current(ticket, registry) do
      :none -> restore_recovery_lease(ticket, generation, registry)
      {:ok, _lease} = current -> current
    end
  end

  defp restore_recovery_lease(ticket, generation, registry) do
    case Store.get(ticket) do
      {:ok, %{generation: ^generation} = receipt} ->
        case Guardian.restore(receipt, registry, verify_receipt: true) do
          {:error, {:workspace_owned, current}} -> current
          {:error, :workspace_receipt_changed} -> current(ticket, registry)
          result -> result
        end

      {:ok, nil} ->
        :none

      {:ok, _replacement} ->
        {:error, :generation_mismatch}

      {:error, _reason} = error ->
        error
    end
  end

  defp call(guardian, message, timeout \\ @guardian_call_timeout) do
    ref = make_ref()
    send(guardian, {:workspace_guardian_call, self(), ref, message})

    receive do
      {:workspace_guardian_reply, ^ref, result} -> result
    after
      timeout -> timeout_result(message)
    end
  end

  defp timeout_result({:track_host_lock, _generation, _lock}), do: {:error, :workspace_ownership_lost}
  defp timeout_result({:expect_provider, _generation, _scope}), do: {:error, :workspace_ownership_lost}

  defp timeout_result({operation, _generation})
       when operation in [
              :activate,
              :expect_provider,
              :cancel_provider_expectation,
              :track_provider,
              :mark_provider_cleanup_unknown,
              :mark_provider_cleanup_succeeded
            ],
       do: {:error, :workspace_ownership_lost}

  defp timeout_result({:release_and_wait, _generation}), do: {:error, :workspace_ownership_lost}
  defp timeout_result({:recover_hold, _generation, _orchestrator_idle?}), do: {:error, :workspace_ownership_lost}
  defp timeout_result({:acquire_host_lock, _generation, _workspace}), do: {:error, :workspace_ownership_lost}
  defp timeout_result(_message), do: {:error, :release_timeout}
end
