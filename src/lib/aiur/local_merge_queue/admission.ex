defmodule Aiur.LocalMergeQueue.Admission do
  @moduledoc false

  alias Aiur.{Commands, Config, Project, ReviewPolicy}
  alias Aiur.Gateway.Placement
  alias Aiur.GitHub.{Access, LandingWithdrawal}
  alias Aiur.LandingWatch.{Journal, TicketLookup, WorkerHandoff}
  alias Aiur.Orchestrator.SnapshotStore
  alias Aiur.PrMerge.{Client, Facts, Gate}

  @spec read(map(), map(), keyword()) :: {:ok, map()} | :hold | {:error, term()}
  def read(observation, settings, opts) do
    with true <- operational?(opts),
         {:ok, token} <- Access.require_token(opts),
         api = Keyword.get(opts, :policy_api, &Client.decision_request(token, Keyword.put(opts, :caller, "local_merge_queue"), &1, &2, &3)),
         {:ok, pr} <- Facts.read(api, settings, observation.number, %{}),
         true <- pr.head == observation.head and pr.merge_queue == false and pr.required == [],
         :ok <- inactive_native_landing(pr, opts),
         :ok <- allowed_ticket(observation, pr, opts),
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

  @spec plan(map(), map(), keyword()) :: {:ok, map()} | :hold
  def plan(observation, settings, opts) do
    queue = settings.merge_policy.local_queue
    labels = observation.labels
    lanes = Map.get(queue, "lanes", %{})
    matches = Enum.filter(labels, &Map.has_key?(lanes, &1))
    decide_plan(Enum.uniq(matches), lanes, queue, settings.merge_policy.premerge_checks, opts)
  end

  defp decide_plan(matches, lanes, queue, premerge_checks, opts) when length(matches) <= 1 do
    lane = List.first(matches)
    extra = Map.get(lanes, lane, %{})
    legacy = premerge_checks |> Enum.with_index(1) |> Map.new(fn {command, index} -> {"premerge:#{index}", %{"command" => command}} end)
    gates = queue["gates"] |> Map.merge(extra) |> Map.merge(legacy) |> Enum.sort()
    requirements = gates |> Enum.flat_map(fn {_name, gate} -> Map.get(gate, "requires", []) end) |> Enum.uniq()
    issue = %{labels: Enum.map(requirements, &("requires:" <> &1))}

    case Keyword.get(opts, :placement_fun, &Placement.check/2).(issue, opts) do
      :unchanged -> {:ok, %{lane: lane, gates: gates, runner: queue["runner"], publish: queue["publish"], requirements: requirements}}
      {:hold, _} -> :hold
    end
  end

  defp decide_plan(_matches, _lanes, _queue, _premerge_checks, _opts), do: :hold

  defp allowed_ticket(_observation, %{ticket: nil}, _opts), do: :ok

  defp allowed_ticket(observation, _pr, opts) do
    case TicketLookup.fetch(observation, opts) do
      {:ok, _ticket, state, false, false} when state in ["ci-wait", "human-review", "merging"] -> :ok
      {:error, _} = error -> error
      _ -> :hold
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
    case Keyword.get(opts, :withdraw_fun, &LandingWithdrawal.withdraw/2).(number, Keyword.put(opts, :caller, "local_merge_queue_withdrawal")) do
      {:ok, _actions} -> :hold
      {:error, reason, _actions} -> {:error, reason}
    end
  end

  defp inactive_native_landing(_pr, _opts), do: :hold
end
