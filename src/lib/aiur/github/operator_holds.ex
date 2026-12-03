defmodule Aiur.GitHub.OperatorHolds do
  @moduledoc false

  alias Aiur.GitHub.{Access, Config, Issues, Labels, TimelineCache}
  alias Aiur.GitHub.DispatchAuthorization.Timeline
  alias Aiur.GitHub.OperatorHolds.Notices
  alias Aiur.Instance.LeaderFence
  alias Aiur.{Issue, WorkflowEngine}
  alias Aiur.LandingWatch.Journal
  alias Aiur.Orchestrator.TicketTransition

  @caller "operator_hold_expiry"
  @writer :operator_hold_expiry

  @spec labels([String.t()], String.t()) :: [String.t()]
  def labels(labels, prefix) do
    executor = Labels.executor_label_prefix(prefix)
    Enum.filter(labels, &hold_label?(&1, prefix, executor))
  end

  defp hold_label?(label, prefix, executor) do
    label in ["#{prefix}:paused", "#{prefix}:conversation"] or
      (String.starts_with?(label, executor) and label != executor)
  end

  @spec reconcile(Issue.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def reconcile(issue, prefix, opts \\ []) do
    markers = labels(issue.labels, prefix)

    with {:ok, decisions} <- evaluate(issue, markers, opts) do
      Enum.reduce_while(decisions, :ok, fn decision, :ok ->
        issue |> reconcile_hold(decision, prefix, opts) |> continue_reconcile()
      end)
    end
  end

  defp continue_reconcile(:ok), do: {:cont, :ok}
  defp continue_reconcile({:error, _reason} = error), do: {:halt, error}

  defp evaluate(_issue, [], _opts), do: {:ok, []}

  defp evaluate(issue, labels, opts) do
    timeline = Keyword.get(opts, :timeline, &timeline/1)
    policy = Keyword.get(opts, :policy, &WorkflowEngine.operator_holds/1)

    with {:ok, events} <- timeline.(issue) do
      now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)
      policy.(%{now: DateTime.to_unix(now, :millisecond), labels: labels, events: Enum.map(events, &encode_event_id/1)})
    end
  end

  defp encode_event_id(%{"id" => id} = event) when is_integer(id), do: %{event | "id" => Integer.to_string(id)}
  defp encode_event_id(event), do: event

  defp timeline(issue) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token() do
      request = fn req -> Access.default_request_fun(Map.put(req, :caller, @caller)) end

      case Timeline.fetch(request, token, owner, repo, issue, []) do
        {:ok, events, etag, single_page?, size, pages} ->
          TimelineCache.put(owner, repo, issue.id, etag, events, single_page?, size, pages)
          {:ok, events}

        {:reused, events} ->
          {:ok, events}

        {:error, _reason} = error ->
          error
      end
    end
  end

  defp reconcile_hold(_issue, %{"action" => "wait"}, _prefix, _opts), do: :ok

  defp reconcile_hold(issue, %{"label" => label, "action" => action} = hold, prefix, opts) when action in ["remind", "expire"] do
    with true <- operator_owned?(issue, hold, prefix, opts),
         {:ok, :release} <- Notices.reconcile(issue.id, hold, opts) do
      release(issue, label, hold, prefix, opts)
    else
      {:error, _reason} = error -> error
      _waiting -> :ok
    end
  end

  defp operator_owned?(issue, %{"label" => label, "actor" => actor}, prefix, opts) do
    if label == "#{prefix}:paused" do
      writer = Keyword.get(opts, :pause_writer, &Journal.pause_writer/1)
      bot = Keyword.get_lazy(opts, :bot_account, &Config.bot_account/0)

      with {:ok, provenance} when provenance in [nil, "approval_pause"] <- writer.(issue.id),
           {:ok, daemon} <- Notices.author(opts) do
        human_labeler?(actor, daemon, bot)
      else
        _unknown -> false
      end
    else
      true
    end
  end

  # The approval journal is local and may miss the label write. GitHub's
  # label actor is required even when the journal has no pause record.
  defp human_labeler?(actor, daemon, bot) do
    login = String.downcase(actor)
    accounts = [String.downcase(daemon), if(is_binary(bot), do: String.downcase(bot))]
    login not in accounts and not String.ends_with?(login, "[bot]")
  end

  defp release(issue, label, hold, prefix, opts) do
    current_issue = Keyword.get(opts, :current_issue, &refresh/1)

    with {:ok, current} <- current_issue.(issue),
         true <- label in current.labels,
         {:ok, [^hold]} <- evaluate(current, [label], opts),
         true <- operator_owned?(current, hold, prefix, opts) do
      remove = Keyword.get(opts, :remove, &TicketTransition.write_marker(&1, :remove, &2, writer: @writer))
      with_leader(opts, fn -> remove.(issue.id, label) end)
    else
      {:error, _reason} = error -> error
      _changed -> :ok
    end
  end

  defp refresh(issue) do
    case Issues.fetch_issue_raw_conditional(issue.id, revalidate: true, caller: @caller) do
      {:ok, %{"state" => "open", "labels" => labels} = raw, _source} when is_list(labels) ->
        current = if Map.has_key?(raw, "pull_request"), do: [], else: Enum.map(labels, &String.downcase(&1["name"] || ""))
        {:ok, %{issue | labels: current}}

      {:ok, _closed, _source} ->
        {:ok, %{issue | labels: []}}

      {:error, _reason} = error ->
        error
    end
  end

  defp with_leader(opts, write) do
    allowed = Keyword.get(opts, :leader, &LeaderFence.allowed?/0)
    if allowed.(), do: write.(), else: LeaderFence.error()
  end
end
