defmodule Aiur.TicketLedger.ReasonLabelRetirement do
  @moduledoc "Paced removal of retired reason labels from the open-ticket bootstrap listing."

  require Logger

  alias Aiur.CodingAgent
  alias Aiur.GitHub.{Access, Client, LocalHold}
  alias Aiur.GitHub.Issues.LabelPages
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.Project.Context
  alias Aiur.TicketLedger.Reasons

  @interval_ms 30_000

  @doc false
  @spec maybe_start(term(), Snapshot.t(), String.t()) :: term()
  def maybe_start(:pending, %Snapshot{status: :available} = snapshot, prefix) do
    project = Context.current()
    Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn -> Context.with_project(project, fn -> sweep(snapshot, prefix) end) end)
  end

  def maybe_start(state, _snapshot, _prefix), do: state

  @doc false
  @spec finish(:ok | {:error, term()}) :: :complete | :pending
  def finish(:ok), do: :complete

  def finish({:error, reason}) do
    Logger.warning("Legacy reason label removal stopped: #{inspect(reason)}")
    :pending
  end

  @spec sweep(Snapshot.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def sweep(snapshot, prefix, opts \\ [])

  def sweep(%Snapshot{status: :available, truncated?: true} = snapshot, prefix, opts) do
    listing = Keyword.get(opts, :list_labeled, &list_labeled/1)

    with {:ok, tickets} <- listing.(prefix) do
      sweep(%{snapshot | tickets: tickets, truncated?: false}, prefix, opts)
    end
  end

  def sweep(%Snapshot{status: :available, tickets: tickets}, prefix, opts) do
    plan =
      Enum.flat_map(tickets, fn ticket ->
        retiring = Enum.filter(Reasons.suffixes(), &("#{prefix}:#{&1}" in ticket.labels))
        if retiring == [], do: [], else: [{ticket, retiring}]
      end)

    sweep_plan(plan, prefix, opts)
  end

  def sweep(_snapshot, _prefix, _opts), do: :ok

  defp list_labeled(prefix) do
    labels = Enum.map(Reasons.suffixes(), &"#{prefix}:#{&1}")

    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token() do
      LabelPages.fetch_issues_for_each_label(labels, &Access.default_request_fun/1, token, owner, repo, prefix)
    end
  end

  defp sweep_plan(plan, prefix, opts) do
    Enum.reduce_while(plan, {:ok, false}, fn {ticket, retiring}, {:ok, wrote?} ->
      case migrate(ticket, retiring, prefix, wrote?, opts) do
        {:ok, _} = result -> {:cont, result}
        {:error, _} = error -> {:halt, error}
      end
    end)
    |> case do
      {:ok, _} -> :ok
      error -> error
    end
  end

  defp migrate(ticket, retiring, prefix, wrote?, opts) do
    {backend, removable} = fallback_provenance(ticket, retiring, opts)
    checkpoint = removable -- ["blocked", "rate-limit-fallback"]

    with :ok <- Reasons.import_legacy(ticket.identifier, checkpoint, backend, opts) do
      remove(ticket.identifier, removable, prefix, wrote?, opts)
    end
  end

  defp fallback_provenance(ticket, retiring, opts) do
    if "rate-limit-fallback" in retiring do
      case Reasons.fallback(ticket.identifier, opts) do
        {:ok, nil} -> legacy_fallback(ticket, retiring, opts)
        {:ok, _} -> {nil, retiring}
        {:error, _} -> {nil, retiring -- ["rate-limit-fallback"]}
      end
    else
      {nil, retiring}
    end
  end

  defp legacy_fallback(ticket, retiring, opts) do
    known = Keyword.get_lazy(opts, :known_backends, &CodingAgent.known_backends/0)

    case for("model:" <> backend <- ticket.labels, backend in known, do: backend) do
      [backend] ->
        {backend, retiring}

      [] ->
        {false, retiring}

      _multiple ->
        Logger.warning("Retained legacy fallback marker for ticket #{ticket.identifier}: multiple model routes")
        {nil, retiring -- ["rate-limit-fallback"]}
    end
  end

  defp remove(identifier, suffixes, prefix, wrote?, opts) do
    sleep = Keyword.get(opts, :sleep, &Process.sleep/1)
    remove = Keyword.get(opts, :remove, &remove_label/2)

    Enum.reduce_while(suffixes, {:ok, wrote?}, fn suffix, {:ok, previous?} ->
      if previous?, do: sleep.(@interval_ms)

      case remove.(identifier, "#{prefix}:#{suffix}") do
        :ok -> {:cont, {:ok, true}}
        {:error, _} = error -> {:halt, error}
      end
    end)
  end

  defp remove_label(identifier, label) do
    TicketTransition.with_writer(:reason_label_retirement, fn ->
      LocalHold.run(fn -> Client.remove_label(identifier, label) end)
    end)
  end
end
