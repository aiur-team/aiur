defmodule Aiur.LocalMergeQueue.Admission do
  @moduledoc false

  alias Aiur.{Commands, Config, Project, ReviewPolicy, TicketBranch}
  alias Aiur.Gateway.Placement
  alias Aiur.GitHub.MergeTransport
  alias Aiur.LandingWatch.{Journal, TicketLookup, WorkerHandoff}
  alias Aiur.LocalMergeQueue.Policy
  alias Aiur.Orchestrator.SnapshotStore
  alias Aiur.PrMerge.{Facts, Gate}

  @spec read(map(), map(), keyword()) :: {:ok, map()} | :hold | {:error, term()}
  def read(observation, settings, opts) do
    with true <- operational?(opts),
         {:ok, ticket} <- allowed_ticket(observation, settings, opts),
         {:ok, token} <- MergeTransport.require_token(opts),
         {:ok, limit} <- request_limit(opts),
         {:ok, %{ticket: ^ticket} = pr} <- Facts.read(bounded_api(token, limit, opts), settings, observation.number, %{}),
         true <- Policy.landing_facts?(pr, observation),
         :ok <- inactive_native_landing(pr, opts),
         {:ok, false} <- Journal.merge_group_head_held?(pr.number, pr.head, opts),
         [] <- Gate.refusals(pr, settings.merge_policy, review_options(pr, settings, opts)),
         :ok <- commands_clear(pr.command_tickets, settings.tracker.github.repo, opts) do
      {:ok, pr}
    else
      {:error, _} = error -> error
      _ -> :hold
    end
  end

  @spec operational?(keyword()) :: boolean()
  def operational?(opts) do
    Keyword.get(opts, :operational_fun, fn ->
      server = Project.via(Aiur.Orchestrator)
      match?({:current, %{globally_paused: false}, _}, SnapshotStore.read(server, 1_000))
    end).()
  end

  @spec settings(keyword()) :: {:ok, map()} | {:error, term()}
  def settings(opts) do
    with {:ok, settings} <- Keyword.get(opts, :settings_fun, &Config.settings/0).(), do: {:ok, ReviewPolicy.resolve_repository(settings)}
  end

  @spec plan(map(), map(), keyword()) :: {:ok, map()} | :hold | {:error, term()}
  def plan(observation, settings, opts) do
    queue = settings.merge_policy.local_queue

    legacy =
      settings.merge_policy.premerge_checks
      |> Enum.with_index(1)
      |> Map.new(fn {command, index} -> {"premerge:#{index}", %{"command" => command}} end)

    required = Map.merge(queue["gates"], legacy)

    with {:ok, lane, gates} <- Policy.gate_plan(observation.labels, required, Map.get(queue, "lanes", %{})) do
      placed_plan(lane, gates, queue, opts)
    end
  end

  defp placed_plan(lane, gates, queue, opts) do
    requirements = gates |> Enum.flat_map(fn {_name, gate} -> Map.get(gate, "requires", []) end) |> Enum.uniq()
    issue = %{labels: Enum.map(requirements, &("requires:" <> &1))}

    case Keyword.get(opts, :placement_fun, &Placement.check/2).(issue, opts) do
      :unchanged -> {:ok, %{lane: lane, gates: gates, runner: queue["runner"], publish: queue["publish"], requirements: requirements}}
      {:hold, _} -> :hold
    end
  end

  defp allowed_ticket(observation, settings, opts) do
    repo = settings.tracker.github.repo
    ticket = observation |> Map.get(:rest) |> ReviewPolicy.ticket_ref(repo) |> TicketBranch.ticket_id()
    decision = if ticket, do: TicketLookup.fetch(observation, opts), else: {:ok, nil}

    case decision do
      {:error, _} = error -> error
      facts -> if Policy.ticket?(facts), do: {:ok, ticket}, else: :hold
    end
  end

  defp request_limit(opts) do
    case Keyword.fetch(opts, :admission_requests) do
      {:ok, limit} -> {:ok, limit}
      :error -> with {:ok, limits} <- Policy.limits(), do: {:ok, limits.admission_requests}
    end
  end

  defp bounded_api(token, limit, opts) do
    transport_opts = Keyword.put(opts, :caller, "local_merge_queue")
    api = Keyword.get(opts, :policy_api, &MergeTransport.request(token, transport_opts, &1, &2, &3))
    requests = :atomics.new(1, [])

    fn method, path, body ->
      if :atomics.add_get(requests, 1, 1) <= limit,
        do: api.(method, path, body),
        else: {:error, :local_merge_admission_budget}
    end
  end

  defp commands_clear([], _repo, _opts), do: :ok

  defp commands_clear(tickets, repo, opts) do
    with {:ok, %MapSet{} = blocked} <- Keyword.get(opts, :blocked_tickets_fun, &Commands.blocked_ticket_ids/0).() do
      keys = Enum.map(tickets, &Commands.decision_ticket_key(%{identifier: &1, url: "https://github.com/#{repo}/issues/#{&1}"}))
      if Enum.any?(keys, &MapSet.member?(blocked, &1)), do: :hold, else: :ok
    end
  end

  defp review_options(pr, settings, opts) do
    handoff = WorkerHandoff.verified?(pr, settings.tracker.github.repo, opts)
    %{reviewed_sha: pr.head, approve_body: nil, inherited: [], worker_handoff_verified?: handoff}
  end

  defp inactive_native_landing(%{head: head, landing: %{"headRefOid" => head, "autoMergeRequest" => nil, "mergeQueueEntry" => nil}}, _opts), do: :ok

  defp inactive_native_landing(%{head: head, number: number, landing: %{"headRefOid" => head, "autoMergeRequest" => auto, "mergeQueueEntry" => queued}}, opts)
       when is_map(auto) or is_map(queued) do
    case Keyword.get(opts, :withdraw_fun, &MergeTransport.withdraw/2).(number, Keyword.put(opts, :caller, "local_merge_queue_withdrawal")) do
      {:ok, _actions} -> :hold
      {:error, reason, _actions} -> {:error, reason}
    end
  end

  defp inactive_native_landing(_pr, _opts), do: :hold
end
