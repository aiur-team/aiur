defmodule Aiur.MainWatch.State do
  @moduledoc "Pure transitions and seven-day inherited-failure evidence for base CI."
  @retention_ms 7 * 24 * 60 * 60 * 1_000
  @passing ~w(success neutral skipped)
  @failing ~w(failure timed_out action_required startup_failure stale cancelled)

  @spec new() :: map()
  def new do
    %{status: :unknown, sha: nil, last_green_sha: nil, red_since: nil, completed_at: nil, event: nil, emitted_signatures: [], history: []}
  end

  @spec with_head(map(), String.t() | nil) :: map()
  def with_head(%{sha: sha} = state, head) when is_binary(head) and head != sha do
    state = Map.put(state, :pending_sha, head)
    if state.status == :red, do: state, else: Map.merge(state, %{status: :pending, last_status: state.status})
  end

  def with_head(state, _head), do: state

  @spec current_or_newer([map()], map(), [String.t()]) :: [map()]
  def current_or_newer([], _state, _commits), do: []

  def current_or_newer(observations, state, commits) do
    current = Enum.find_index(commits, &(&1 == state.sha))
    latest_sha = List.last(observations).sha
    latest = Enum.find_index(commits, &(&1 == latest_sha))
    if is_integer(current) and is_integer(latest) and latest > current, do: [], else: observations
  end

  @spec fixer_observations([map()], map()) :: [map()]
  def fixer_observations(observations, state) do
    observations = if observations == [] and state.status == :red, do: Enum.filter(state.history, &(&1.sha == state.sha)), else: observations
    Enum.map(observations, &Map.put(&1, :last_green_sha, state.last_green_sha))
  end

  @spec green_observation?(map()) :: boolean()
  def green_observation?(observation), do: not Map.get(observation, :failed_workflow, false) and Enum.all?(observation.checks, &(&1.conclusion in @passing))

  @spec observation_status(map()) :: :green | :red | :unknown
  def observation_status(observation) do
    if complete?(observation), do: if(green_observation?(observation), do: :green, else: :red), else: :unknown
  end

  @spec validate_cached_green(map(), map()) :: %{baseline_state: map(), baseline_events: [{String.t(), map()}]}
  def validate_cached_green(%{status: :green, sha: sha} = state, %{watched_workflows: workflows, observations: observations} = result) do
    entry = Enum.find(state.history, &(&1.sha == sha)) || %{}
    names = workflow_names(entry)
    requirements = Map.get(result, :required_workflows, %{})
    required = Map.get(requirements, sha, workflows)

    {baseline, events} =
      if not Enum.any?(observations, &(&1.sha == sha)) and names != [] and Enum.any?(required, &(&1 not in names)) do
        restore_before(state, sha, requirements)
      else
        {state, []}
      end

    {baseline, events} = suppress_obsolete_failure(baseline, events, state, result)
    %{baseline_state: baseline, baseline_events: events}
  end

  def validate_cached_green(state, _result), do: %{baseline_state: state, baseline_events: []}

  defp restore_before(state, sha, requirements) do
    earlier = Enum.take_while(state.history, &(&1.sha != sha))
    previous = Enum.find(Enum.reverse(earlier), &(not green_observation?(&1) or Enum.all?(Map.get(requirements, &1.sha, []), fn name -> name in workflow_names(&1) end)))
    history = if previous, do: Enum.take_while(earlier, &(&1.sha != previous.sha)) ++ [previous], else: []
    green = history |> Enum.filter(&green_observation?/1) |> List.last()
    state = %{state | status: :unknown, sha: nil, last_green_sha: if(green, do: green.sha), red_since: nil, completed_at: nil, event: nil, history: history}
    state = if previous && not green_observation?(previous), do: forget_alert(state, previous), else: state
    if previous, do: observe(state, previous, previous.completed_at), else: {state, []}
  end

  defp forget_alert(state, observation) do
    identity = alert_identity(observation)
    Map.update!(state, :emitted_signatures, &Enum.reject(&1, fn {signature, _at} -> signature == identity end))
  end

  defp suppress_obsolete_failure(baseline, [_ | _] = events, original, %{observations: observations, commits: commits}) do
    latest = List.last(observations)
    old_index = Enum.find_index(commits, &(&1 == baseline.sha))
    new_index = if latest, do: Enum.find_index(commits, &(&1 == latest.sha))

    if not is_nil(latest) and observation_status(latest) == :green and is_integer(new_index) and (is_nil(old_index) or new_index < old_index) do
      {%{baseline | status: :unknown, sha: nil, red_since: nil, completed_at: nil, event: nil, emitted_signatures: original.emitted_signatures}, []}
    else
      {baseline, events}
    end
  end

  defp suppress_obsolete_failure(baseline, events, _original, _result), do: {baseline, events}

  defp workflow_names(entry) do
    entry |> Map.get(:run_fingerprint, []) |> List.wrap() |> Enum.flat_map(fn run -> if is_tuple(run) and tuple_size(run) > 0, do: [elem(run, 0)], else: [] end)
  end

  @spec observe(map(), map(), integer()) :: {map(), [{String.t(), map()}]}
  def observe(state, observation, now) do
    state = expire(state, now)

    if complete?(observation) do
      state = remember(state, observation)
      transition(state, observation)
    else
      {state, []}
    end
  end

  @spec record_history(map(), map(), integer()) :: map()
  def record_history(state, observation, now) do
    state = expire(state, now)
    state = if complete?(observation), do: remember(state, observation), else: state
    green = state.history |> Enum.filter(&green_observation?/1) |> List.last()
    if green, do: %{state | last_green_sha: green.sha}, else: state
  end

  @spec inherited?(map(), String.t(), String.t()) :: :inherited | :not_inherited | :unknown
  def inherited?(state, name, merge_base) do
    inherited?(state, name, merge_base, state.history |> Enum.map(& &1.sha) |> Enum.reverse())
  end

  @spec inherited?(map(), String.t(), String.t(), [String.t()]) :: :inherited | :not_inherited | :unknown
  def inherited?(state, name, merge_base, commits) do
    order = commits |> Enum.reverse() |> Enum.with_index() |> Map.new()

    case Map.fetch(order, merge_base) do
      :error -> :unknown
      {:ok, base_index} -> inherited_check(state.history, name, order, base_index)
    end
  end

  defp expire(state, now) do
    history = Enum.reject(state.history, &(&1.completed_at < now - @retention_ms))
    signatures = Enum.reject(state.emitted_signatures, fn {_signature, at} -> at < now - @retention_ms end)
    %{state | history: history, emitted_signatures: signatures}
  end

  defp complete?(observation) do
    (observation.checks != [] or Map.get(observation, :failed_workflow, false)) and is_integer(observation.completed_at) and
      Enum.all?(observation.checks, &(&1.conclusion in (@passing ++ @failing))) and
      (Map.get(observation, :failed_workflow, false) or Enum.all?(observation.checks, &(&1.conclusion != "cancelled")))
  end

  defp remember(state, observation) do
    entry = Map.take(observation, [:sha, :event, :started_at, :completed_at, :checks, :digest, :run_fingerprint, :failed_workflow, :failed_workflows, :details_incomplete, :run_urls, :suspect_merges])
    history = Enum.reject(state.history, &(&1.sha == entry.sha)) ++ [entry]
    %{state | history: history}
  end

  defp transition(state, observation) do
    if green_observation?(observation), do: green(state, observation), else: red(state, observation)
  end

  defp green(state, observation) do
    payload = payload(state, observation)
    recovery = Map.merge(payload, %{red_since: state.red_since, recovered_at: observation.completed_at})
    events = if state.status == :red, do: [{"system.main.ci.failed.resolved", recovery}], else: []
    {%{state | status: :green, sha: observation.sha, last_green_sha: observation.sha, red_since: nil, completed_at: observation.completed_at, event: Map.get(observation, :event)}, events}
  end

  defp red(state, observation) do
    {topic, _signature} = signature = alert_identity(observation)
    emitted? = Enum.any?(state.emitted_signatures, fn {previous, _at} -> previous == signature end)
    events = if emitted?, do: [], else: [{topic, payload(state, observation)}]
    signatures = if emitted?, do: state.emitted_signatures, else: [{signature, observation.completed_at} | state.emitted_signatures]
    first_red_at = Map.get(observation, :started_at) || observation.completed_at
    since = if state.status == :red, do: state.red_since, else: first_red_at
    {%{state | status: :red, sha: observation.sha, red_since: since, completed_at: observation.completed_at, event: Map.get(observation, :event), emitted_signatures: signatures}, events}
  end

  defp alert_identity(observation) do
    digest = observation.digest
    flaked = digest.flake_only and digest.tests != :unknown and not digest.truncated
    topic = if flaked, do: "system.main.ci.flaked", else: "system.main.ci.failed"
    {topic, signature(observation, flaked)}
  end

  defp signature(observation, false) do
    checks = observation.checks |> Enum.filter(&(&1.conclusion in @failing)) |> Enum.map(& &1.name) |> Enum.sort()
    observation.digest.signature || if(checks == [], do: {:unknown_workflows, Enum.sort(Map.get(observation, :failed_workflows, []))}, else: {:unknown, checks})
  end

  defp signature(observation, true), do: Enum.sort(Enum.map(observation.digest.tests, & &1.identity))

  defp payload(state, observation) do
    %{
      sha: observation.sha,
      signature: observation.digest.signature,
      run_urls: Map.get(observation, :run_urls, []),
      failing_checks: Enum.filter(observation.checks, &(&1.conclusion in @failing)),
      failing_tests: observation.digest.tests,
      last_green_sha: state.last_green_sha,
      suspect_merges: Map.get(observation, :suspect_merges, [])
    }
  end

  defp inherited_check(history, name, order, base_index) do
    evidence =
      history
      |> Enum.flat_map(fn entry -> check_evidence(entry, name, order) end)
      |> Enum.sort_by(&elem(&1, 0))

    failures = Enum.filter(evidence, fn {index, conclusion} -> index <= base_index and conclusion in @failing end)
    verified = Enum.any?(failures, fn {failed_at, _} -> recovered_after_base?(evidence, failed_at, base_index) end)

    cond do
      verified -> :inherited
      evidence == [] -> :unknown
      true -> :not_inherited
    end
  end

  defp check_evidence(entry, name, order) do
    with {:ok, index} <- Map.fetch(order, entry.sha),
         %{conclusion: conclusion} <- Enum.find(entry.checks, &(&1.name == name)) do
      [{index, conclusion}]
    else
      _ -> []
    end
  end

  defp recovered_after_base?(evidence, failed_at, base_index) do
    case Enum.find(evidence, fn {index, conclusion} -> index > failed_at and conclusion in @passing end) do
      {index, _} -> index > base_index
      nil -> false
    end
  end
end
