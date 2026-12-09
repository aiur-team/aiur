defmodule Aiur.LandingWatch.ConflictUpdate do
  @moduledoc "Requests a capped, exact-head base update for an approved pull request."

  alias Aiur.GitHub.{Access, CIRecovery, LandingWithdrawal}
  alias Aiur.LandingWatch.{AgentReviewRecovery, Classifier, Journal, PolicyLanding, TicketLookup}

  @caller "landing_watch_conflict_update"
  @arm_attempts 5

  @type result :: :updated | :held | :skip | {:refused, [String.t()]} | {:error, term()}

  @spec attempt(map(), keyword()) :: result()
  def attempt(observation, opts) do
    if eligible?(observation, opts), do: attempt_unheld(observation, opts), else: :skip
  end

  defp attempt_unheld(%{number: number, head: head} = observation, opts) do
    case Journal.merge_group_head_held?(number, head, opts) do
      {:ok, true} -> :held
      {:ok, false} -> attempt_owned(observation, opts)
      {:error, _} = error -> error
    end
  end

  defp eligible?(%{merge_queue_entry: nil, draft?: false, raw: raw, base_oid: base, number: number, head: head}, opts)
       when is_binary(base) and base != "" and is_integer(number) and is_binary(head) do
    raw["reviewDecision"] != "CHANGES_REQUESTED" and
      (Classifier.approved_at_head?(raw) or opts[:recovery_review] == :verified)
  end

  defp eligible?(_observation, _opts), do: false

  defp attempt_owned(observation, opts) do
    case idle_ticket(observation, opts) do
      {:ok, _issue} -> attempt_eligible(observation, opts)
      other -> other
    end
  end

  defp idle_ticket(observation, opts) do
    if TicketLookup.same_repo?(observation), do: lookup_idle_ticket(observation, opts), else: :skip
  end

  defp lookup_idle_ticket(observation, opts) do
    case TicketLookup.fetch(observation, opts) do
      {:ok, issue, state, _paused?, false} when state not in ["foreign", "other"] ->
        if worker_idle?(issue, opts), do: {:ok, issue}, else: :held

      {:ok, _issue, state, _paused?, true} when state not in ["foreign", "other"] ->
        :held

      {:ok, _issue, _state, _paused?, _held?} ->
        :skip

      {:error, :pull_request_not_linked_to_ticket_branch} ->
        :skip

      {:error, _} = error ->
        error
    end
  end

  defp worker_idle?(issue, opts),
    do: Keyword.get(opts, :worker_live_fun, &TicketLookup.live_worker?/1).(issue) == false

  defp attempt_eligible(observation, opts) do
    with {:ok, state} <- Journal.state(opts) do
      case get_in(state, [key(observation), "update_branch"]) do
        %{"base" => base, "result" => result} when base == observation.base_oid and result in ["accepted", "attempted"] -> :held
        %{"base" => base, "result" => "refused", "files" => files} when base == observation.base_oid -> {:refused, files}
        _ -> reserve_and_update(observation, opts)
      end
    end
  end

  defp reserve_and_update(observation, opts) do
    with {:ok, review} <- review_mode(observation, opts),
         :ok <- verify_live(observation, review, opts),
         {:ok, issue} <- idle_ticket(observation, opts),
         :ok <- Journal.reserve_merge_group_requeue(Keyword.get(opts, :now_ms, System.system_time(:millisecond)), opts),
         :ok <- prepare_review_update(observation, review, opts),
         true <- worker_idle?(issue, opts),
         :ok <- record_stale_attempt(observation, review, opts) do
      update(observation, review, opts)
    else
      {:error, :merge_group_requeue_limit_reached} -> :held
      false -> :held
      {:error, _} = error -> error
      skipped -> skipped
    end
  end

  defp verify_live(%{state: "OPEN", number: number, head: head, base: branch, base_oid: base}, review, opts) do
    observe = Keyword.get(opts, :update_observe_fun, &CIRecovery.observe/2)

    case observe.(number, opts) do
      {:ok, %{"state" => "OPEN", "headRefOid" => ^head, "baseRefName" => ^branch, "baseRefOid" => ^base, "isDraft" => false, "mergeQueueEntry" => nil, "reviewDecision" => decision}}
      when decision == "APPROVED" or (review == :verified and decision in [nil, "", "REVIEW_REQUIRED"]) ->
        :ok

      {:ok, _} ->
        :held

      {:error, _} = error ->
        error
    end
  end

  defp verify_live(_observation, _review, _opts), do: :ok

  defp prepare_review_update(_observation, :human, _opts), do: :ok

  defp prepare_review_update(observation, review, opts) do
    with :ok <- AgentReviewRecovery.preserve_authorization(observation, review, opts) do
      AgentReviewRecovery.disarm(observation, opts)
    end
  end

  defp review_mode(observation, opts) do
    case Keyword.fetch(opts, :recovery_review) do
      {:ok, mode} -> {:ok, mode}
      :error -> AgentReviewRecovery.mode(observation, opts)
    end
  end

  defp record_stale_attempt(observation, review, opts) do
    if opts[:stale_base_update], do: record_update(observation, review, "attempted", opts), else: :ok
  end

  defp update(observation, review, opts) do
    github_opts = Keyword.put(opts, :caller, @caller)

    case Keyword.get(opts, :update_branch_fun, &CIRecovery.update_branch/3).(observation.number, observation.head, github_opts) do
      {:ok, _} ->
        with :ok <- record_update(observation, review, "accepted", opts), do: :updated

      {:error, {:github, :http, %{status: 422}}} ->
        refused(observation, opts)

      {:error, _} = error ->
        error
    end
  end

  defp refused(observation, opts) do
    files =
      if opts[:stale_base_update] do
        []
      else
        case Keyword.get(opts, :conflict_files_fun, &conflict_files/2).(observation, opts) do
          {:ok, files} when is_list(files) -> files
          _ -> []
        end
      end

    with :ok <- record(observation, %{"result" => "refused", "files" => files}, opts),
         :ok <- drop_arm(observation, opts),
         do: {:refused, files}
  end

  @doc "Reconciles auto-merge only after the accepted base merge becomes the observed head."
  @spec retry_arm(map(), keyword()) :: :ok | {:error, term()}
  def retry_arm(%{number: number, head: head} = observation, opts) when is_integer(number) and is_binary(head) do
    with {:ok, state} <- Journal.state(opts) do
      case get_in(state, ["conflict_update_arms", to_string(number)]) do
        %{"from" => ^head} -> :ok
        %{} = row -> retry_arm_row(observation, row, opts)
        _ -> :ok
      end
    end
  end

  def retry_arm(_observation, _opts), do: :ok

  defp retry_arm_row(observation, %{"from" => from} = row, opts) do
    cond do
      not match?([^from, _], observation[:head_parents]) -> drop_arm(observation, opts)
      observation[:draft?] != false or is_map(observation[:merge_queue_entry]) -> drop_arm(observation, opts)
      observation[:review_decision] == "CHANGES_REQUESTED" -> drop_arm(observation, opts)
      Map.get(row, "attempts", 0) >= @arm_attempts -> :ok
      true -> restore_if_idle(observation, Map.put_new(row, "agent_review", "human"), opts)
    end
  end

  defp retry_arm_row(observation, _row, opts), do: drop_arm(observation, opts)

  defp restore_if_idle(observation, row, opts) do
    case idle_ticket(observation, opts) do
      {:ok, issue} -> restore_arm(observation, row, issue, opts)
      :skip -> drop_arm(observation, opts)
      :held -> :ok
      {:error, _} = error -> error
    end
  end

  defp restore_arm(observation, row, issue, opts) do
    managed? = PolicyLanding.managed?(observation, opts)
    base_verified? = not managed? and verify_merge_base(observation, row, opts)

    result =
      case row["agent_review"] do
        "human" when base_verified? -> AgentReviewRecovery.restore_human(observation, row, opts, fn -> arm(observation, opts) end)
        "human" -> :ok
        _ when base_verified? -> AgentReviewRecovery.restore(observation, row, issue, opts, fn -> arm(observation, opts) end)
        _ -> AgentReviewRecovery.request_review(observation, issue, opts)
      end

    case result do
      :ok -> drop_arm(observation, opts)
      {:error, reason} -> count_failed_arm(observation, row, reason, opts)
    end
  end

  defp verify_merge_base(%{head_parents: [_, base]}, %{"base" => base}, _opts), do: true

  defp verify_merge_base(%{head_parents: [_, base], base_oid: base}, row, opts) do
    case row["base"] do
      nil -> true
      previous -> forward_base?(previous, base, opts)
    end
  end

  defp verify_merge_base(_observation, _row, _opts), do: false

  defp forward_base?(previous, base, opts) do
    read = Keyword.get(opts, :update_compare_fun, &CIRecovery.read/2)

    is_binary(previous) and is_binary(base) and String.match?(previous, ~r/\A[0-9a-f]{40}\z/) and String.match?(base, ~r/\A[0-9a-f]{40}\z/) and
      match?({:ok, %{"status" => "ahead"}}, read.("/compare/#{previous}...#{base}?per_page=1", opts))
  end

  defp record_update(observation, review, result, opts) do
    row = %{"from" => observation.head, "base" => observation.base_oid, "agent_review" => Atom.to_string(review), "attempts" => 0}

    Journal.update(opts, fn state ->
      updated = put_result(state, observation, %{"result" => result})
      arms = Map.get(updated, "conflict_update_arms", %{})
      {:ok, Map.put(updated, "conflict_update_arms", Map.put(arms, to_string(observation.number), row))}
    end)
  end

  defp arm(observation, opts) do
    cond do
      is_map(observation[:auto_merge_request]) -> :ok
      is_binary(observation[:node_id]) -> Keyword.get(opts, :auto_merge_fun, &LandingWithdrawal.enable_auto_merge/3).(observation.node_id, observation.head, opts)
      true -> {:error, :missing_pull_request_node_id}
    end
  end

  defp save_arm(observation, row, opts) do
    Journal.update(opts, fn state ->
      arms = Map.get(state, "conflict_update_arms", %{})
      {:ok, Map.put(state, "conflict_update_arms", Map.put(arms, to_string(observation.number), row))}
    end)
  end

  defp drop_arm(observation, opts) do
    Journal.update(opts, fn state ->
      arms = Map.get(state, "conflict_update_arms", %{})
      {:ok, Map.put(state, "conflict_update_arms", Map.delete(arms, to_string(observation.number)))}
    end)
  end

  defp count_failed_arm(observation, row, reason, opts) do
    attempts = Map.get(row, "attempts", 0) + 1

    with :ok <- save_arm(observation, Map.put(row, "attempts", attempts), opts) do
      if attempts == @arm_attempts, do: auto_merge_attention(observation, reason, opts), else: :ok
    end
  end

  defp auto_merge_attention(observation, reason, opts) do
    message = "Landing watcher merged the base into approved PR ##{observation.number}, but auto-merge could not be armed (#{inspect(reason)}); re-enqueue it after CI."
    emitter = Keyword.get(opts, :alert_emitter, &Aiur.Alerts.emit_system/2)
    _ = emitter.("system.pr.landing.conflict_update_unarmed", central: true, durable: true, needs_attention: true, message: message, reason: message)
    :ok
  end

  defp record(observation, row, opts) do
    Journal.update(opts, &{:ok, put_result(&1, observation, row)})
  end

  defp put_result(state, observation, row) do
    entry = Map.get(state, key(observation), %{})
    Map.put(state, key(observation), Map.put(entry, "update_branch", Map.put(row, "base", observation.base_oid)))
  end

  @doc "Files that conflict when the PR head merges its base, from a persistent local bare cache."
  @spec conflict_files(map(), keyword()) :: {:ok, [String.t()]} | {:error, term()}
  def conflict_files(%{number: number, base: base}, opts) when is_integer(number) and is_binary(base) do
    # Per-PR refs: daemons sharing ~/.aiur must not overwrite each other's head between fetch and merge-tree.
    with {:ok, _base_sha, files} <- dry_merge("refs/aiur/conflict/#{number}", base, {:remote, "refs/pull/#{number}/head"}, opts),
         do: {:ok, files}
  end

  def conflict_files(_observation, _opts), do: {:error, :invalid_conflict_observation}

  @doc """
  Dry-merges a head into the current base in the local bare cache and returns the base
  commit with the conflicting files. The head is a ref on the remote or a local checkout's HEAD.
  """
  @spec dry_merge(String.t(), String.t(), {:remote, String.t()} | {:checkout, Path.t()}, keyword()) ::
          {:ok, String.t(), [String.t()]} | {:error, term()}
  def dry_merge(refs, base, head, opts) do
    with {:ok, {remote, env}} <- remote(opts) do
      cache = Keyword.get_lazy(opts, :conflict_cache, &default_cache/0)
      git = fn args -> git(cache, args, env) end

      with :ok <- File.mkdir_p(cache),
           {_, 0} <- git.(["init", "--bare", "--quiet"]),
           :ok <- fetch_merge_sides(cache, refs, {remote, env}, base, head),
           {base_sha, 0} <- git.(["rev-parse", "#{refs}/base"]),
           {:ok, files} <- merge_tree_files(git.(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "#{refs}/base", "#{refs}/head"])) do
        {:ok, String.trim(base_sha), files}
      else
        {:error, _} = error -> error
        _ -> {:error, :conflict_fetch_failed}
      end
    end
  end

  defp fetch_merge_sides(cache, refs, {remote, env}, base, {:remote, head}),
    do: fetch(cache, env, remote, ["+refs/heads/#{base}:#{refs}/base", "+#{head}:#{refs}/head"])

  # The remote credential stays out of the fetch from the agent's checkout.
  defp fetch_merge_sides(cache, refs, {remote, env}, base, {:checkout, path}) do
    with :ok <- fetch(cache, env, remote, ["+refs/heads/#{base}:#{refs}/base"]),
         do: fetch(cache, [], path, ["+HEAD:#{refs}/head"])
  end

  defp fetch(cache, env, source, refspecs) do
    case git(cache, ["fetch", "--no-tags", "--quiet", source | refspecs], env) do
      {_, 0} -> :ok
      _ -> {:error, :conflict_fetch_failed}
    end
  end

  @doc "Checks the candidate merge against the base and each queued PR currently ahead."
  @spec conflicts_with_queue(map(), [pos_integer()], keyword()) :: {:ok, [pos_integer()]} | {:error, term()}
  def conflicts_with_queue(%{number: number, base: base}, ahead, opts)
      when is_integer(number) and is_binary(base) and is_list(ahead) do
    with {:ok, {remote, env}} <- remote(opts) do
      cache = Keyword.get_lazy(opts, :conflict_cache, &default_cache/0)
      refs = "refs/aiur/conflict/#{number}"

      git_env =
        [
          {"GIT_AUTHOR_NAME", "Aiur Queue Preflight"},
          {"GIT_AUTHOR_EMAIL", "queue-preflight@aiur.invalid"},
          {"GIT_COMMITTER_NAME", "Aiur Queue Preflight"},
          {"GIT_COMMITTER_EMAIL", "queue-preflight@aiur.invalid"}
        ] ++ env

      git = fn args -> git(cache, args, git_env) end
      refspecs = ["+refs/heads/#{base}:#{refs}/base", "+refs/pull/#{number}/head:#{refs}/candidate"] ++ Enum.map(ahead, &"+refs/pull/#{&1}/head:#{refs}/ahead/#{&1}")

      with :ok <- File.mkdir_p(cache),
           {_, 0} <- git.(["init", "--bare", "--quiet"]),
           {_, 0} <- git.(["fetch", "--no-tags", "--quiet", remote | refspecs]) do
        check_queue_merges(git, refs, ahead, opts)
      else
        _ -> {:error, :conflict_fetch_failed}
      end
    end
  end

  def conflicts_with_queue(_observation, _ahead, _opts), do: {:error, :invalid_conflict_observation}

  defp check_queue_merges(git, refs, ahead, opts) do
    candidate = "#{refs}/candidate"
    base = "#{refs}/base"
    merge = Keyword.get(opts, :merge_commit_fun, fn left, right -> merge_commit(git, left, right) end)

    with {:ok, _base_candidate_merge} <- merge.(base, candidate) do
      case test_candidate_after_each_ahead(ahead, base, candidate, refs, merge) do
        {:conflict, prs} -> {:ok, prs}
        result -> result
      end
    end
  end

  defp test_candidate_after_each_ahead(ahead, base, candidate, refs, merge) do
    Enum.reduce_while(ahead, {:ok, base}, fn number, {:ok, queue_merge} ->
      check_candidate_after_ahead(number, queue_merge, candidate, refs, merge)
    end)
    |> case do
      {:ok, _queue_merge} -> {:ok, []}
      other -> other
    end
  end

  defp check_candidate_after_ahead(number, queue_merge, candidate, refs, merge) do
    case merge.(queue_merge, "#{refs}/ahead/#{number}") do
      {:ok, commit} ->
        case merge.(commit, candidate) do
          {:ok, _candidate_merge} -> {:cont, {:ok, commit}}
          {:error, :merge_conflict} -> {:halt, {:conflict, [number]}}
          {:error, reason} -> {:halt, {:error, reason}}
        end

      {:error, reason} ->
        {:halt, {:error, reason}}
    end
  end

  defp merge_commit(git, left, right) do
    case git.(["merge-tree", "--write-tree", "--no-messages", left, right]) do
      {tree, 0} ->
        case git.(["commit-tree", String.trim(tree), "-p", left, "-p", right, "-m", "queue preflight"]) do
          {commit, 0} -> {:ok, String.trim(commit)}
          _ -> {:error, :merge_commit_failed}
        end

      {_output, 1} ->
        {:error, :merge_conflict}

      _ ->
        {:error, :merge_tree_failed}
    end
  end

  # With -z the output is the tree OID, then each conflicted path, NUL-separated.
  defp merge_tree_files({_output, 0}), do: {:ok, []}
  defp merge_tree_files({output, 1}), do: {:ok, output |> String.split("\0", trim: true) |> tl() |> Enum.uniq()}
  defp merge_tree_files(_result), do: {:error, :merge_tree_failed}

  # stderr stays out of the parsed -z output; the low-speed limit aborts a stalled fetch.
  defp git(cache, args, env) do
    env = [{"GIT_HTTP_LOW_SPEED_LIMIT", "1000"}, {"GIT_HTTP_LOW_SPEED_TIME", "60"} | env]
    System.cmd("git", ["-C", cache | args], env: env)
  rescue
    _ -> {"", 127}
  end

  defp remote(opts) do
    case Keyword.get(opts, :conflict_remote) do
      remote when is_binary(remote) ->
        {:ok, {remote, []}}

      _ ->
        with {:ok, {owner, repo}} <- Access.parse_repo(), {:ok, token} <- Access.require_token(opts) do
          header = "AUTHORIZATION: basic " <> Base.encode64("x-access-token:" <> token)
          env = [{"GIT_CONFIG_COUNT", "1"}, {"GIT_CONFIG_KEY_0", "http.https://github.com/.extraheader"}, {"GIT_CONFIG_VALUE_0", header}, {"GIT_TERMINAL_PROMPT", "0"}]
          {:ok, {"https://github.com/#{owner}/#{repo}.git", env}}
        end
    end
  end

  defp default_cache do
    {:ok, {owner, repo}} = Access.parse_repo()
    Path.expand("~/.aiur/repo/#{owner}/#{repo}/conflict-files.git")
  end

  defp key(observation), do: "#{observation.number}:#{observation.head}"
end
