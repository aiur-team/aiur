defmodule Aiur.LandingWatch.PolicyLanding do
  @moduledoc false

  alias Aiur.{Commands, ReviewPolicy, TicketBranch}
  alias Aiur.GitHub.{Access, LandingWithdrawal}
  alias Aiur.LandingWatch.{Journal, TicketLookup, WorkerHandoff}
  alias Aiur.PrMerge.{Facts, Gate, Queue}

  @landing_states ["ci-wait", "human-review", "merging"]

  @spec managed?(map(), keyword()) :: boolean()
  def managed?(observation, opts) do
    case settings(opts) do
      {:ok, settings} -> policy(observation, settings).mode != "legacy"
      {:error, _} -> true
    end
  end

  @spec process(map(), keyword()) :: :legacy | :ok | {:error, term()}
  def process(observation, opts) do
    case settings(opts) do
      {:ok, settings} -> process(observation, ReviewPolicy.resolve_repository(settings), policy(observation, settings), opts)
      {:error, reason} -> {:error, {:review_policy_unavailable, reason}}
    end
  end

  defp process(_observation, _settings, %{mode: "legacy"}, _opts), do: :legacy

  defp process(%{state: "OPEN", base: base} = observation, %{tracker: %{base_branch: base}} = settings, _policy, opts) do
    result =
      with :ok <- eligible_ticket(observation, settings, opts),
           false <- observation.draft? do
        evaluate(observation, settings, opts)
      else
        true -> :hold
        other -> other
      end

    case result do
      {:ready, pr, api} ->
        deliver(observation, pr, api, settings, opts)

      :foreign ->
        :ok

      :hold ->
        withdraw(observation, opts)

      {:error, _} = error ->
        with :ok <- withdraw(observation, opts), do: error
    end
  end

  defp process(_observation, _settings, _policy, _opts), do: :ok

  defp evaluate(observation, settings, opts) do
    with {:ok, false} <- Journal.merge_group_head_held?(observation.number, observation.head, opts),
         {:ok, token} <- Access.require_token(opts),
         api <- Keyword.get(opts, :policy_api, &request(token, opts, &1, &2, &3)),
         {:ok, pr} <- facts(api, settings, observation, opts),
         :ok <- command_gate(pr.command_tickets, opts) do
      {:ready, pr, api}
    else
      {:error, _} = error -> error
      _ -> :hold
    end
  end

  defp facts(api, settings, observation, opts) do
    with {:ok, pr} <- Facts.read(api, settings, observation.number, %{}),
         true <- pr.head == observation.head and pr.review_policy.mode != "legacy",
         handoff <- WorkerHandoff.verified?(pr, settings.tracker.github.repo, opts),
         [] <- Gate.refusals(pr, settings.merge_policy, %{reviewed_sha: observation.head, approve_body: nil, inherited: [], worker_handoff_verified?: handoff}) do
      {:ok, pr}
    else
      {:error, _} = error -> error
      _ -> :hold
    end
  end

  defp eligible_ticket(observation, settings, opts) do
    if ticket(observation, settings) do
      case TicketLookup.fetch(observation, opts) do
        {:ok, _ticket, "foreign", _paused?, _held?} -> :foreign
        {:ok, _ticket, state, false, false} when state in @landing_states -> :ok
        {:error, _} = error -> error
        _ -> :hold
      end
    else
      :ok
    end
  end

  defp command_gate([], _opts), do: :ok

  defp command_gate(tickets, opts) do
    case Keyword.get(opts, :blocking_commands_fun, &Commands.open_blocking_decision_ids/1).(tickets) do
      {:ok, []} -> :ok
      {:ok, _ids} -> :hold
      {:error, _} = error -> error
    end
  end

  # GitHub's native auto-merge could execute on a later head. Managed PRs land
  # through a head-pinned mutation once both review and required CI are ready.
  defp deliver(%{auto_merge_request: arm} = observation, _pr, _api, _settings, opts) when is_map(arm), do: withdraw(observation, opts)
  defp deliver(%{merge_queue_entry: entry}, _pr, _api, _settings, _opts) when is_map(entry), do: :ok

  # Custom checks run PR-authored code on the host. Keep them on the
  # explicitly invoked operator path, never the background daemon.
  defp deliver(_observation, _pr, _api, %{merge_policy: %{premerge_checks: [_ | _]}}, _opts), do: :ok

  defp deliver(observation, %{merge_queue: true} = pr, api, _settings, opts) do
    with {:ok, entry} <- Queue.enqueue(api, pr), do: Journal.mark_landed(observation.number, pr.head, entry, opts)
  end

  defp deliver(_observation, pr, api, %{tracker: %{github: %{repo: repo}}}, _opts) do
    case api.("put", "repos/#{repo}/pulls/#{pr.number}/merge", Facts.merge_body(pr)) do
      {:ok, %{"merged" => true}} -> :ok
      {:ok, _} -> {:error, :merge_unconfirmed}
      {:error, _} = error -> error
    end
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

  defp policy(observation, settings) do
    ReviewPolicy.effective(settings.merge_policy, ticket(observation, settings))
  end

  defp ticket(observation, settings),
    do: observation |> Map.get(:rest) |> ReviewPolicy.ticket_ref(settings.tracker.github.repo) |> TicketBranch.ticket_id()

  defp settings(opts), do: Keyword.get(opts, :policy_settings, &Aiur.Config.settings/0).()
end
