defmodule Aiur.MainWatch.Fixer do
  @moduledoc "Files and reconciles fixer tickets from the base-CI background task."
  alias Aiur.GitHub.{Access, Config, MainFixer, StatePolicy}
  alias Aiur.MainWatch.{FixerEvidence, FixerGitHub, FixerWatchdog, State}
  require Logger

  @spec reconcile([map()], map(), keyword()) :: :ok | {:error, term()}
  def reconcile(observations, watch, opts \\ [])

  def reconcile(observations, %{on_red: "dispatch_fixer"} = watch, opts) when observations != [] do
    observation = List.last(observations)

    with {:ok, issues} <- call(opts, :fixer_open, [watch.fixer_label, opts], &FixerGitHub.open/2),
         issues = Enum.filter(issues, &(not is_nil(MainFixer.marker(&1["body"])))),
         :ok <- act(observation, observations, issues, watch, opts) do
      FixerWatchdog.check(own(issues), opts)
    else
      {:error, _reason} = error -> retry_or_alert(error, observations, watch, opts)
    end
  end

  def reconcile(_observations, _watch, _opts), do: :ok

  defp classification(observation) do
    {state, _events} = State.observe(State.new(), observation, System.system_time(:millisecond))
    state.status
  end

  defp act(observation, observations, issues, watch, opts) do
    case classification(observation) do
      :green ->
        recover(own(issues), observation.sha, opts)

      :red ->
        flake? = observation.digest.flake_only and observation.digest.tests != :unknown and not observation.digest.truncated
        if not flake? and confirmed?(observation, observations, opts), do: file(observation, issues, watch, opts), else: :ok

      _ ->
        :ok
    end
  end

  defp confirmed?(observation, observations, opts) do
    rerun? = Enum.any?(Map.get(observation, :run_fingerprint, []), &failed_rerun?/1)
    history = Keyword.get(opts, :history, []) ++ Enum.drop(observations, -1)
    previous = List.last(Enum.reject(history, &(&1.sha == observation.sha)))

    rerun? or
      (is_map(previous) and classification(previous) == :red and
         Enum.any?(observation.checks, fn check ->
           check.conclusion not in ~w(success neutral skipped) and Enum.any?(previous.checks, &(&1.name == check.name and &1.conclusion not in ~w(success neutral skipped)))
         end))
  rescue
    error ->
      Logger.error("default-branch fixer confirmation failed; treating red as unconfirmed: " <> Exception.format(:error, error, __STACKTRACE__))
      false
  end

  # github.ex emits {name, id, attempt, suite, status, conclusion, started, completed}; persisted history may hold the older 7-element shape.
  defp failed_rerun?(run) when is_tuple(run) and tuple_size(run) >= 6, do: elem(run, 2) > 1 and elem(run, 5) not in ~w(success neutral skipped)
  defp failed_rerun?(_run), do: false

  defp file(observation, issues, watch, opts) do
    signature = signature(observation)
    matching = Enum.find(issues, fn issue -> String.contains?(issue["body"], "signature=#{signature}") or overlap?(issue["body"], observation.digest.tests) end)

    case matching do
      nil ->
        once("create:#{signature}:#{observation.sha}", opts, fn -> create(observation, body(observation, signature, opts), watch, opts) end)

      issue ->
        # A foreign fixer still matches, so this instance neither comments on it nor files a duplicate.
        if Aiur.Instance.skip?(issue, issue["labels"], :main_watch_fixer), do: :ok, else: comment_run(issue, observation, opts)
    end
  end

  defp own(issues), do: Enum.reject(issues, &Aiur.Instance.skip?(&1, &1["labels"], :main_watch_fixer))

  defp comment_run(issue, observation, opts) do
    id = to_string(issue["number"])

    same_run =
      String.contains?(issue["body"], "signature=#{signature(observation)} sha=#{observation.sha}") and
        Enum.all?(observation.run_urls, &String.contains?(issue["body"], &1)) and observation.run_urls != []

    cond do
      same_run and is_map(Keyword.get(opts, :fixer_context)) and incomplete_evidence?(issue["body"]) ->
        once("evidence:#{id}:#{hash({signature(observation), observation.sha, observation.run_urls})}", opts, fn ->
          retry_evidence(issue, id, observation, opts)
        end)

      same_run ->
        :ok

      true ->
        once("run:#{id}:#{hash({signature(observation), observation.sha, observation.run_urls})}", opts, fn ->
          call(opts, :fixer_comment, [id, body(observation, signature(observation), opts), opts], &FixerGitHub.comment/3)
        end)
    end
  end

  defp retry_evidence(issue, id, observation, opts) do
    updated = body(observation, signature(observation), opts)
    if String.contains?(issue["body"], updated), do: :ok, else: call(opts, :fixer_comment, [id, updated, opts], &FixerGitHub.comment/3)
  end

  defp incomplete_evidence?(body) do
    case Regex.scan(~r/<!-- aiur:main-watch evidence=(complete|incomplete) -->/, body, capture: :all_but_first) |> List.last() do
      ["complete"] -> false
      _ -> true
    end
  end

  defp create(observation, body, watch, opts) do
    # Always dispatchable: a red main fails every PR's check, so parking the fixer for triage is merge-queue downtime (#8705).
    state_label = StatePolicy.state_label(Config.label_prefix(), "todo")
    issue = %{"title" => "#{Aiur.Config.base_branch()} red at #{String.slice(observation.sha, 0, 12)}", "body" => body, "labels" => [state_label, "priority:1", "complexity:1", watch.fixer_label]}

    with {:ok, _created} <- call(opts, :fixer_create, [issue, opts], &FixerGitHub.create/2) do
      refresh(opts)
    end
  end

  defp shared_budget_hold?({:aiur, :locally_held, %{reason: :shared_budget}}), do: true
  defp shared_budget_hold?(_reason), do: false

  defp retry_or_alert({:error, reason} = error, observations, watch, opts) do
    case {broker_timeout?(reason), Keyword.get(opts, :fixer_broker_timeout_retried?, false)} do
      {true, false} ->
        Logger.warning("fixer retrying after GitHub broker timeout")
        Keyword.get(opts, :local_hold_sleep_fun, &Process.sleep/1).(Access.backoff_base_ms())
        reconcile(observations, watch, Keyword.put(opts, :fixer_broker_timeout_retried?, true))

      _ ->
        topic = if shared_budget_hold?(reason), do: "system.main.fixer.held", else: "system.main.fixer.failed"
        alert(topic, %{reason: inspect(reason)}, opts)
        error
    end
  end

  defp broker_timeout?({:github, kind, %{reason: :github_budget_broker_timeout}}) when kind in [:local_hold, :timeout], do: true

  defp broker_timeout?(%{classification: kind, detail: %{reason: :github_budget_broker_timeout}})
       when kind in [:local_hold, :timeout],
       do: true

  defp broker_timeout?(_reason), do: false

  defp refresh(opts) do
    case Keyword.get(opts, :fixer_refresh, &Aiur.Orchestrator.request_refresh/0).() do
      status when is_map(status) or status == :ok -> :ok
      reason -> alert("system.main.fixer.dispatch_unavailable", %{reason: inspect(reason)}, opts)
    end
  end

  defp recover(issues, sha, opts) do
    Enum.reduce_while(issues, :ok, fn issue, :ok ->
      id = to_string(issue["number"])
      result = once("recovery:#{id}:#{hash(issue["body"])}", opts, fn -> recovery(id, sha, opts) end)
      if result == :ok, do: {:cont, :ok}, else: {:halt, result}
    end)
  end

  defp recovery(id, sha, opts) do
    with {:ok, open?} <- call(opts, :fixer_pr_open?, [id, opts], &FixerGitHub.pr_open?/2),
         :ok <- call(opts, :fixer_comment, [id, "#{Aiur.Config.base_branch()} is green at #{sha}. This ticket remains open; fixer PRs wait for full CI.", opts], &FixerGitHub.comment/3) do
      if not open?, do: alert("system.main.fixer.no_pr", %{issue: id, sha: sha}, opts)
      :ok
    end
  end

  defp overlap?(body, tests) when is_list(tests), do: not String.contains?(body, "<!-- aiur:main-watch test=") or Enum.any?(tests, &String.contains?(body, test_marker(&1.identity)))
  defp overlap?(_body, _tests), do: true
  defp test_marker(identity), do: "<!-- aiur:main-watch test=#{hash(identity)} -->"
  defp signature(observation), do: observation.digest.signature || hash(observation.checks |> Enum.reject(&(&1.conclusion in ~w(success neutral skipped))) |> Enum.map(& &1.name) |> Enum.sort())
  defp hash(value), do: :crypto.hash(:sha256, :erlang.term_to_binary(value)) |> Base.encode16(case: :lower)

  defp body(observation, signature, opts) do
    evidence = FixerEvidence.collect(observation, opts)
    tests = observation.digest.tests
    detail = if is_list(tests), do: Enum.map_join(tests, "\n", &"- #{&1.identity} (#{&1.classification}) #{test_marker(&1.identity)}"), else: "Unknown; inspect the failing checks."
    jobs = Enum.map_join(evidence.jobs, "\n", &job_detail/1)
    jobs = if evidence.jobs_complete, do: jobs, else: jobs <> "\nSome failed jobs or test names are unavailable; inspect the run logs."
    suspects = Enum.map_join(evidence.suspects, "\n", &suspect_detail/1)
    suspects = if evidence.suspects_complete, do: suspects, else: suspects <> "\nThe merge range or its PR associations are incomplete."
    command = if evidence.commands != [], do: Enum.map_join(evidence.commands, "\n", &"- `#{&1}`"), else: "Unknown; inspect the repository's CI workflow."
    completeness = evidence_completeness(evidence)

    """
    <!-- aiur:main-watch signature=#{signature} sha=#{observation.sha} -->
    <!-- aiur:main-watch evidence=#{completeness} -->
    #{Aiur.Config.base_branch()} CI failed at #{observation.sha}. Last green: #{evidence.last_green_sha || "unknown"}.

    Runs: #{Enum.join(observation.run_urls, "\n")}
    Failing checks: \n#{Enum.map_join(Enum.reject(observation.checks, &(&1.conclusion in ~w(success neutral skipped))), "\n", &"- #{&1.name}: #{&1.conclusion}")}

    Failing tests:
    #{detail}

    Failed jobs and test log excerpts:
    #{jobs}

    Suspect PRs (early merges marked):
    #{suspects}

    Reproduce locally:
    #{command}

    This PR waits for full CI. Diagnose and fix the base CI failure; do not automatically revert a suspect PR.
    """
  end

  defp evidence_completeness(evidence) do
    complete = evidence.jobs_complete and evidence.suspects_complete and evidence.commands != [] and Enum.all?(evidence.suspects, &(Map.get(&1, :impact) != :unknown))
    if complete, do: "complete", else: "incomplete"
  end

  defp job_detail(job) do
    lines = Enum.map_join(job.lines, "\n", &"  - `#{&1.excerpt}`")
    suffix = if job.truncated, do: " (test list truncated)", else: ""
    "- #{job.name}" <> suffix <> if(lines == "", do: " (test names unavailable)", else: "\n" <> lines)
  end

  defp suspect_detail(pr) do
    early = if Map.get(pr, :early, false) == true, do: " (early merge)", else: ""

    impact =
      case Map.get(pr, :impact) do
        :touches -> "touches failing test or import"
        :no_match -> "no matching test or import"
        _ -> "test/import overlap unknown"
      end

    "- PR ##{pr.number}#{early}: #{impact}"
  end

  @spec once(String.t(), keyword(), (-> :ok | {:error, term()})) :: :ok | {:error, term()}
  def once(identity, opts, action) do
    key = Access.key_for_repo(:main_watch, Config.repo(), "fixer:" <> identity)
    read = Keyword.get(opts, :fixer_read, &Access.fetch_resource/1)
    write = Keyword.get(opts, :fixer_write, fn key -> with :ok <- Access.put_resource(key, %{"done" => true}, source: :mutation), do: Access.flush() end)

    case read.(key) do
      {:ok, %{data: %{"done" => true}}} -> :ok
      _ -> with :ok <- action.(), do: write.(key)
    end
  end

  @spec alert(String.t(), map(), keyword()) :: :ok
  def alert(topic, payload, opts) do
    Keyword.get(opts, :fixer_alert, fn topic, payload ->
      Aiur.Signal.alert(topic, message: "Base CI fixer: #{inspect(payload)}", durable: true, needs_attention: true, exchange_payload: payload)
    end).(
      topic,
      payload
    )
  end

  defp call(opts, name, args, default), do: apply(Keyword.get(opts, name, default), args)
end
