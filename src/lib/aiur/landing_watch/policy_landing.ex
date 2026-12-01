defmodule Aiur.LandingWatch.PolicyLanding do
  @moduledoc false

  alias Aiur.{Commands, ReviewPolicy, ReviewPolicyRuntime, TicketBranch}
  alias Aiur.GitHub.{Access, LandingWithdrawal}
  alias Aiur.LandingWatch.{Journal, TicketLookup, WorkerHandoff}
  alias Aiur.PrMerge.{Facts, Gate, Queue}

  @spec managed?(map(), keyword()) :: boolean()
  def managed?(_observation, opts) do
    case settings(opts) do
      {:ok, settings} -> ReviewPolicy.configured?(settings.merge_policy)
      {:error, _} -> true
    end
  end

  @spec process(map(), keyword()) :: :legacy | :ok | {:error, term()}
  def process(observation, opts) do
    case settings(opts) do
      {:ok, settings} ->
        if ReviewPolicy.configured?(settings.merge_policy),
          do: observe(observation, ReviewPolicy.resolve_repository(settings), opts),
          else: :legacy

      {:error, reason} ->
        {:error, {:review_policy_unavailable, reason}}
    end
  end

  defp observe(observation, settings, opts) do
    open_on_base? = observation.state == "OPEN" and observation.base == settings.tracker.base_branch

    case ticket_facts(observation, settings, open_on_base?, opts) do
      {:ok, ticket} -> apply_observation(observation, settings, ticket, open_on_base?, opts)
      {:error, _} = error -> hold_after_error(observation, opts, error)
    end
  end

  defp apply_observation(_observation, _settings, %{state: "human-review"}, _open_on_base?, _opts),
    do: :ok

  defp apply_observation(observation, settings, ticket, open_on_base?, opts) do
    owned? = open_on_base? and ticket != %{state: "foreign"}

    with {:ok, held?} <- held(observation, owned?, opts),
         signals <- %{phase: "observe", open: observation.state == "OPEN", sameBase: open_on_base?, draft: observation.draft?, ticket: ticket, held: held?},
         {:ok, action} <- ReviewPolicyRuntime.landing_action(signals) do
      observe_action(action, observation, settings, opts)
    else
      {:error, _} = error when owned? -> hold_after_error(observation, opts, error)
      {:error, _} = error -> error
    end
  end

  defp observe_action("leave", _observation, _settings, _opts), do: :ok
  defp observe_action("withdraw", observation, _settings, opts), do: withdraw(observation, opts)

  defp observe_action("read", observation, settings, opts) do
    with {:ok, token} <- Access.require_token(opts),
         api <- Keyword.get(opts, :policy_api, &request(token, opts, &1, &2, &3)),
         {:ok, pr} <- Facts.read(api, settings, observation.number, %{}),
         {:ok, decisions} <- blocking_commands(pr.command_tickets, opts),
         handoff <- WorkerHandoff.verified?(pr, settings.tracker.github.repo, opts),
         refusals <- Gate.refusals(pr, settings.merge_policy, %{reviewed_sha: observation.head, approve_body: nil, inherited: [], worker_handoff_verified?: handoff}),
         signals <- delivery_facts(observation, pr, settings.merge_policy, refusals, decisions),
         {:ok, action} <- ReviewPolicyRuntime.landing_action(signals) do
      deliver(action, observation, pr, api, settings.tracker.github.repo, opts)
    else
      {:error, _} = error -> hold_after_error(observation, opts, error)
    end
  end

  defp delivery_facts(observation, pr, policy, refusals, decisions) do
    %{
      phase: "deliver",
      refusals: refusals,
      blockingCommands: decisions,
      armed: is_map(Map.get(observation, :auto_merge_request)),
      queued: is_map(Map.get(observation, :merge_queue_entry)),
      customChecks: policy.premerge_checks != [],
      queuedBranch: pr.merge_queue
    }
  end

  defp ticket_facts(_observation, _settings, false, _opts), do: {:ok, nil}

  defp ticket_facts(observation, settings, true, opts) do
    if ticket(observation, settings) do
      case TicketLookup.fetch(observation, opts) do
        {:ok, _ticket, "foreign", _, _} -> {:ok, %{state: "foreign"}}
        {:ok, _ticket, state, paused?, held?} -> {:ok, %{state: state, paused: paused?, held: held?}}
        {:error, _} = error -> error
      end
    else
      {:ok, nil}
    end
  end

  defp held(observation, true, opts), do: Journal.merge_group_head_held?(observation.number, observation.head, opts)
  defp held(_observation, false, _opts), do: {:ok, false}

  defp blocking_commands([], _opts), do: {:ok, []}

  defp blocking_commands(tickets, opts),
    do: Keyword.get(opts, :blocking_commands_fun, &Commands.open_blocking_decision_ids/1).(tickets)

  defp deliver("leave", _observation, _pr, _api, _repo, _opts), do: :ok
  defp deliver("withdraw", observation, _pr, _api, _repo, opts), do: withdraw(observation, opts)

  defp deliver("enqueue", observation, pr, api, _repo, opts) do
    with {:ok, entry} <- Queue.enqueue(api, pr), do: Journal.mark_landed(observation.number, pr.head, entry, opts)
  end

  defp deliver("merge", _observation, pr, api, repo, _opts) do
    case api.("put", "repos/#{repo}/pulls/#{pr.number}/merge", Facts.merge_body(pr)) do
      {:ok, %{"merged" => true}} -> :ok
      {:ok, _} -> {:error, :merge_unconfirmed}
      {:error, _} = error -> error
    end
  end

  defp hold_after_error(observation, opts, error) do
    with :ok <- withdraw(observation, opts), do: error
  end

  defp withdraw(observation, opts) do
    if is_map(Map.get(observation, :auto_merge_request)) or is_map(Map.get(observation, :merge_queue_entry)) do
      case Keyword.get(opts, :policy_withdraw_fun, &LandingWithdrawal.withdraw/2).(observation.number, Keyword.put(opts, :caller, "landing_watch_review_policy")) do
        {:ok, _actions} -> :ok
        {:error, reason, _actions} -> {:error, reason}
      end
    else
      :ok
    end
  end

  defp request(token, opts, method, path, body) do
    method = %{"get" => :get, "post" => :post, "put" => :put}[method]
    url = if path == "graphql", do: Access.graphql_url(), else: "#{Access.base_url()}/#{path}"
    request = %{method: method, url: url, token: token, body: body, caller: "landing_watch_review_policy", freshness: :decision}

    case Keyword.get(opts, :request_fun, &Access.default_request_fun/1).(request) do
      {:ok, %{status: status, body: body}} when status in 200..299 -> decode(body)
      {:ok, %{status: 404}} -> {:error, "GitHub 404: not found"}
      {:ok, %{status: status}} -> {:error, {:github_status, status}}
      {:error, _} = error -> error
    end
  end

  defp decode(body) when is_binary(body), do: Jason.decode(body)
  defp decode(body), do: {:ok, body}

  defp ticket(observation, settings),
    do: observation |> Map.get(:rest) |> ReviewPolicy.ticket_ref(settings.tracker.github.repo) |> TicketBranch.ticket_id()

  defp settings(opts), do: Keyword.get(opts, :policy_settings, &Aiur.Config.settings/0).()
end
