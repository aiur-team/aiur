defmodule Aiur.TicketLedger.ReasonLabelRetirement do
  @moduledoc "Paced removal of retired reason labels from the open-ticket bootstrap listing."

  require Logger

  alias Aiur.{CodingAgent, Config, Project, TestRunState}
  alias Aiur.GitHub.Client
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.Project.Context
  alias Aiur.TicketLedger.Reasons

  @interval_ms 30_000

  @doc false
  @spec project_child(Project.t()) :: Supervisor.child_spec()
  def project_child(project) do
    Supervisor.child_spec({Task, fn -> Context.with_project(project, &run_project/0) end}, id: __MODULE__, restart: :temporary)
  end

  defp run_project do
    if enabled?() and Config.tracker_kind() == "github" do
      snapshot = fn -> %Snapshot{status: :available, truncated?: true} end
      run_with_retry(snapshot, GitHubConfig.label_prefix())
    end
  end

  @doc false
  @spec primary_child((-> :ok | {:error, term()}), (-> Snapshot.t())) :: Supervisor.child_spec()
  def primary_child(subscribe, snapshot) do
    Supervisor.child_spec({Task, fn -> watch_listing(subscribe, snapshot) end}, id: __MODULE__, restart: :temporary)
  end

  defp watch_listing(subscribe, snapshot) do
    prefix = GitHubConfig.label_prefix()

    if enabled?() and not Reasons.retirement_complete?(prefix, []) and subscribe.() == :ok do
      sweep_listing(snapshot, prefix)
    end
  end

  defp enabled?, do: Application.get_env(:aiur, :open_ticket_poll?, true) and not TestRunState.active?()

  defp sweep_listing(snapshot, prefix) do
    result =
      case snapshot.() do
        %Snapshot{status: :available} -> run_with_retry(snapshot, prefix)
        _ -> :pending
      end

    await_listing(result, snapshot, prefix)
  end

  defp await_listing(:complete, _snapshot, _prefix), do: :ok

  defp await_listing(:pending, snapshot, prefix) do
    receive do
      {:open_tickets_updated, %{status: :available}} -> sweep_listing(snapshot, prefix)
    end
  end

  defp run_with_retry(snapshot, prefix) do
    case run(snapshot.(), prefix) do
      :ok ->
        :complete

      {:error, reason} ->
        Logger.warning("Legacy reason label retirement will retry in one minute: #{inspect(reason)}")
        Process.sleep(60_000)
        snapshot.() |> run(prefix) |> finish()
    end
  end

  defp finish(:ok), do: :complete

  defp finish({:error, reason}) do
    Logger.warning("Legacy reason label removal stopped: #{inspect(reason)}")
    :pending
  end

  @doc "Runs an idempotent migration pass and records completion in the project ledger."
  @spec run(Snapshot.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def run(snapshot, prefix, opts \\ [])

  def run(%Snapshot{status: :available} = snapshot, prefix, opts) do
    if Reasons.retirement_complete?(prefix, opts) do
      :ok
    else
      with :ok <- sweep(snapshot, prefix, opts), do: Reasons.mark_retirement_complete(prefix, opts)
    end
  end

  def run(_snapshot, _prefix, _opts), do: {:error, :open_ticket_listing_unavailable}

  defp sweep(%Snapshot{status: :available, truncated?: true} = snapshot, prefix, opts) do
    listing = Keyword.get(opts, :list_labeled, &list_labeled/1)

    with {:ok, tickets} <- listing.(prefix) do
      sweep(%{snapshot | tickets: tickets, truncated?: false}, prefix, opts)
    end
  end

  defp sweep(%Snapshot{status: :available, tickets: tickets}, prefix, opts) do
    plan = Enum.flat_map(tickets, &plan_ticket(&1, String.downcase(prefix)))
    sweep_plan(plan, opts)
  end

  defp list_labeled(prefix) do
    labels = Enum.map(Reasons.suffixes(), &"#{prefix}:#{&1}")

    Client.list_open_issues_by_labels(labels, prefix)
  end

  defp plan_ticket(ticket, prefix) do
    labels = Map.new(ticket.labels, &{String.downcase(&1), &1})

    retiring =
      for suffix <- Reasons.suffixes(),
          label = labels["#{prefix}:#{suffix}"],
          do: {suffix, label}

    if retiring == [], do: [], else: [{ticket, retiring}]
  end

  defp sweep_plan(plan, opts) do
    Enum.reduce_while(plan, {:ok, false}, fn {ticket, retiring}, {:ok, wrote?} ->
      case migrate(ticket, retiring, wrote?, opts) do
        {:ok, _} = result -> {:cont, result}
        {:error, _} = error -> {:halt, error}
      end
    end)
    |> case do
      {:ok, _} -> :ok
      error -> error
    end
  end

  defp migrate(ticket, retiring, wrote?, opts) do
    checkpoint = Enum.map(retiring, &elem(&1, 0)) -- ["blocked", "rate-limit-fallback"]
    labels = Enum.map(retiring, &elem(&1, 1))

    with {:ok, backend} <- fallback_provenance(ticket, retiring, opts),
         :ok <- Reasons.import_legacy(ticket.identifier, checkpoint, backend, opts) do
      remove(ticket.identifier, labels, wrote?, opts)
    end
  end

  defp fallback_provenance(ticket, retiring, opts) do
    if List.keymember?(retiring, "rate-limit-fallback", 0) do
      case Reasons.fallback(ticket.identifier, opts) do
        {:ok, nil} -> {:ok, legacy_fallback(ticket, opts)}
        {:ok, _} -> {:ok, nil}
        {:error, _} = error -> error
      end
    else
      {:ok, nil}
    end
  end

  defp legacy_fallback(ticket, opts) do
    known = Keyword.get_lazy(opts, :known_backends, &CodingAgent.known_backends/0)

    case Reasons.legacy_fallback(ticket.labels, known) do
      backend when is_binary(backend) ->
        backend

      nil ->
        false

      :ambiguous ->
        Logger.warning("Ticket #{ticket.identifier} has multiple model routes. Preserving them without assigning fallback ownership.")
        false
    end
  end

  defp remove(identifier, labels, wrote?, opts) do
    sleep = Keyword.get(opts, :sleep, &Process.sleep/1)
    remove = Keyword.get(opts, :remove, &remove_label/2)

    Enum.reduce_while(labels, {:ok, wrote?}, fn label, {:ok, previous?} ->
      if previous?, do: sleep.(@interval_ms)

      case remove.(identifier, label) do
        :ok -> {:cont, {:ok, true}}
        {:error, _} = error -> {:halt, error}
      end
    end)
  end

  defp remove_label(identifier, label) do
    TicketTransition.with_writer(:reason_label_retirement, fn ->
      Client.retire_issue_label(identifier, label)
    end)
  end
end
