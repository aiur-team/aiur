defmodule Aiur.Orchestrator.State.RunningEntries do
  @moduledoc false
  alias Aiur.{Issue, TrackerIdentity}
  alias Aiur.Orchestrator.{CiLifecycle, State}

  @staging_timeout_seconds 120

  @spec find_issue_id_for_ref(map(), term()) :: term() | nil
  def find_issue_id_for_ref(running, ref) do
    running
    |> Enum.find_value(fn {issue_id, %{ref: running_ref}} ->
      if running_ref == ref, do: issue_id
    end)
  end

  @spec running_entry_session_id(term()) :: String.t()
  def running_entry_session_id(%{session_id: session_id}) when is_binary(session_id),
    do: session_id

  def running_entry_session_id(_running_entry), do: "n/a"

  @spec issue_context(Issue.t()) :: String.t()
  def issue_context(%Issue{id: issue_id, identifier: identifier}) do
    "issue_id=#{issue_id} issue_identifier=#{identifier}"
  end

  @spec active_running_count(term()) :: non_neg_integer()
  def active_running_count(running) when is_map(running) do
    Enum.count(running, fn {_issue_id, entry} -> active_running_entry?(entry) end)
  end

  def active_running_count(_running), do: 0

  @spec paused_running_count(term()) :: non_neg_integer()
  def paused_running_count(running) when is_map(running) do
    Enum.count(running, fn
      {_issue_id, entry} -> paused_running_entry?(entry)
    end)
  end

  def paused_running_count(_running), do: 0

  # Paused entries that keep their fleet reservation. A deliberate/Executor
  # pause holds its slot so the polling loop cannot auto-claim replacement
  # work. CI-wait, dependency-blocked, and duration-capped pauses are the
  # exception: the daemon owns that wait (or the agent has simply hit its time
  # cap and is parked for review), so the parked runner releases normal
  # dispatch capacity — holding the slot would convert the time cap into a
  # capacity leak where parked agents accumulate against the fleet limit
  # (#2329).
  # A provider usage limit belongs here for the same reason: the account, not
  # this agent, is what the fleet waits on. A tracker `agent:paused` label
  # (`:label_override`) releases too: a consumer that pauses many tickets must
  # not starve dispatch. Any pause on a `ci-wait` ticket
  # releases too: its PR is handed off and the daemon owns that wait (#4694).
  # An Executor-decision wait also releases: the answer is already durable and
  # dispatch/worker messaging owns the resume, so keeping the paused slot adds
  # no safety.
  @non_reserving_pause_reasons [
    :ci_wait,
    :blocker_dependency,
    :optimistic_blocker_failed,
    :max_agent_duration,
    :usage_limit_exhausted,
    :label_override,
    :input_required
  ]

  @spec non_reserving_pause_reason?(term()) :: boolean()
  def non_reserving_pause_reason?(reason), do: reason in @non_reserving_pause_reasons

  @spec reserved_paused_running_count(term()) :: non_neg_integer()
  def reserved_paused_running_count(running) when is_map(running) do
    Enum.count(running, fn
      {_issue_id, %{paused_reason: reason}} when reason in @non_reserving_pause_reasons -> false
      {_issue_id, entry} -> paused_running_entry?(entry) and not CiLifecycle.ci_wait_state?(get_in(entry, [:issue, Access.key(:state)]))
    end)
  end

  def reserved_paused_running_count(_running), do: 0

  @spec reserved_paused_entries(term()) :: [{term(), map()}]
  def reserved_paused_entries(running) when is_map(running) do
    Enum.filter(running, fn {_issue_id, entry} ->
      reserved_paused_running_count(%{"entry" => entry}) == 1
    end)
  end

  def reserved_paused_entries(_running), do: []

  @spec active_running_entry?(term()) :: boolean()
  def active_running_entry?(entry) when is_map(entry) do
    not (completed_running_entry?(entry) or paused_running_entry?(entry) or
           deactivated_running_entry?(entry) or error_running_entry?(entry))
  end

  def active_running_entry?(_entry), do: false

  @spec live_active_running_count(term()) :: non_neg_integer()
  def live_active_running_count(running) when is_map(running) do
    Enum.count(running, fn {_issue_id, entry} -> live_active_running_entry?(entry) end)
  end

  def live_active_running_count(_running), do: 0

  @doc "Whether an active entry occupies a slot: every one except a fence-held entry whose worker is gone."
  @spec live_active_running_entry?(term()) :: boolean()
  def live_active_running_entry?(entry), do: active_running_entry?(entry) and not lost_fenced_entry?(entry)

  # Only a fence-held entry whose worker is gone (lost in a restart) releases its slot (#8268);
  # an exited pid keeps it until its DOWN is handled, so a slot is never handed out twice.
  defp lost_fenced_entry?(entry), do: is_map(Map.get(entry, :lifecycle_fence)) and is_nil(Map.get(entry, :pid)) and not live_worker?(entry)

  @doc "Whether an entry has a live worker process or a turn in flight, whatever its status."
  @spec live_worker?(term()) :: boolean()
  def live_worker?(entry) when is_map(entry), do: live_worker_pid?(Map.get(entry, :pid)) or is_binary(Map.get(entry, :turn_id)) or staged_replacement?(entry)
  def live_worker?(_entry), do: false

  # Replacement staging sites set :staged_at on the pid-less entry; Launch builds a fresh entry
  # without it. A replacement that has not started within the bound counts as lost.
  defp staged_replacement?(%{staged_at: %DateTime{} = staged_at} = entry),
    do: is_nil(Map.get(entry, :pid)) and DateTime.diff(DateTime.utc_now(), staged_at, :second) < @staging_timeout_seconds

  defp staged_replacement?(_entry), do: false

  defp live_worker_pid?(pid) when is_pid(pid) and node(pid) == node(), do: Process.alive?(pid)
  defp live_worker_pid?(pid) when is_pid(pid), do: true
  defp live_worker_pid?(_pid), do: false
  @spec paused_running_entry?(term()) :: boolean()
  def paused_running_entry?(entry) when is_map(entry) do
    (control_status(entry) || :working) == :paused
  end

  def paused_running_entry?(_entry), do: false

  @spec error_running_entry?(term()) :: boolean()
  def error_running_entry?(entry) when is_map(entry) do
    (control_status(entry) || :working) == :error
  end

  def error_running_entry?(_entry), do: false

  @spec sleeping_running_entry?(term()) :: boolean()
  def sleeping_running_entry?(entry) when is_map(entry) do
    (control_status(entry) || :working) == :sleeping
  end

  def sleeping_running_entry?(_entry), do: false

  @spec completed_running_entry?(term()) :: boolean()
  def completed_running_entry?(entry) when is_map(entry) do
    control_status(entry) == :completed
  end

  def completed_running_entry?(_entry), do: false

  @spec completed_provenance?(term()) :: boolean()
  def completed_provenance?(entry) when is_map(entry) do
    completed_running_entry?(entry) or Map.get(entry, :completed_provenance) == true
  end

  def completed_provenance?(_entry), do: false

  @spec deactivated_running_entry?(term()) :: boolean()
  def deactivated_running_entry?(entry) when is_map(entry) do
    control_status(entry) == :deactivated
  end

  def deactivated_running_entry?(_entry), do: false

  # A running entry's control metadata is normally a map written by the
  # dispatcher or the worker's control protocol. A corrupt or partially
  # restored entry can carry anything else, and `get_in/2` over that value
  # raises — inside a read-only status projection that used to take the whole
  # Orchestrator call down before the pause control call could run (#7537).
  # Row reads use this helper so a corrupt value degrades to "no control
  # metadata"; control calls that act on the entry keep their own crash guard
  # and still report the corruption.
  @spec control_map(term()) :: map()
  def control_map(entry) when is_map(entry) do
    case Map.get(entry, :control) do
      %{} = control -> control
      _corrupt -> %{}
    end
  end

  def control_map(_entry), do: %{}

  defp control_status(entry), do: Map.get(control_map(entry), :status)

  @spec find_running_key_by_identifier(map(), String.t()) :: term() | nil
  def find_running_key_by_identifier(running, identifier) do
    Enum.find_value(running, fn
      {issue_id, %{identifier: id}} -> if to_string(id) == identifier, do: issue_id, else: nil
      _ -> nil
    end)
  end

  # Freeze the runtime clock while the agent is paused and shift
  # `started_at` forward on resume so `now - started_at` excludes the
  # paused interval. The age column in the agent list (and any other
  # consumer of `running_seconds/2`) stops advancing while paused.
  @spec apply_pause_runtime_clock(map(), atom(), atom(), term()) :: map()
  def apply_pause_runtime_clock(entry, :working, :paused, now) when is_map(entry) do
    Map.put(entry, :paused_at, now)
  end

  def apply_pause_runtime_clock(entry, :paused, :working, now) when is_map(entry) do
    shift_started_at_by_pause(entry, now)
  end

  def apply_pause_runtime_clock(entry, _previous, _next, _now), do: entry

  @spec thaw_pause_clock(map(), term(), atom(), term()) :: map()
  def thaw_pause_clock(running, issue_id, previous_status, now) when is_map(running) do
    case Map.get(running, issue_id) do
      nil ->
        running

      entry ->
        Map.put(running, issue_id, shift_started_at_by_pause_if(entry, previous_status, now))
    end
  end

  @spec shift_started_at_by_pause_if(map(), atom(), term()) :: map()
  def shift_started_at_by_pause_if(entry, :paused, now),
    do: shift_started_at_by_pause(entry, now)

  def shift_started_at_by_pause_if(entry, _previous, _now), do: entry

  # A duration-capped pause is owned by `reset_duration_clock_if_capped/4`
  # (Executor resume -> fresh budget, automated resume -> preserve overrun),
  # so the thaw must only un-freeze the pause clock (clear `paused_at`) and
  # must NOT credit the paused interval back into `started_at`. Crediting it
  # would advance `started_at` toward now and silently reset the overrun on
  # an automated resume — the exact #420 leak. Other pauses keep the normal
  # "exclude the paused interval" shift.
  @spec shift_started_at_by_pause(map(), term()) :: map()
  def shift_started_at_by_pause(%{paused_reason: :max_agent_duration} = entry, %DateTime{}) do
    Map.put(entry, :paused_at, nil)
  end

  def shift_started_at_by_pause(%{paused_at: %DateTime{} = paused_at} = entry, %DateTime{} = now) do
    paused_for = max(0, DateTime.diff(now, paused_at, :second))

    entry
    |> Map.update(:started_at, nil, fn
      %DateTime{} = started_at -> DateTime.add(started_at, paused_for, :second)
      other -> other
    end)
    |> Map.put(:paused_at, nil)
  end

  def shift_started_at_by_pause(entry, _now), do: entry

  @spec issue_tag(term()) :: String.t() | nil
  def issue_tag(%Issue{} = issue) do
    issue
    |> Issue.label_names()
    |> Enum.find(fn label -> is_binary(label) and String.starts_with?(label, "agent:") end)
  end

  def issue_tag(_issue), do: nil

  @spec find_running_by_identifier(map(), String.t()) :: map() | nil
  def find_running_by_identifier(running, issue_identifier) do
    Enum.find_value(running, fn
      {_issue_id, %{identifier: identifier} = entry} ->
        if to_string(identifier) == issue_identifier, do: entry, else: nil

      _ ->
        nil
    end)
  end

  @doc false
  @spec find_unique_running_by_identity(map(), TrackerIdentity.t()) ::
          {:ok, map(), String.t()} | {:error, :no_running_agent | :ambiguous_identifier}
  def find_unique_running_by_identity(running, %TrackerIdentity{} = identity) when is_map(running) do
    case find_unique_running_key_by_identity(running, identity) do
      {:ok, _issue_id, entry} -> unique_identifier_target(running, entry)
      {:error, reason} -> {:error, reason}
    end
  end

  def find_unique_running_by_identity(_running, _identity), do: {:error, :no_running_agent}

  @doc false
  @spec find_unique_running_key_by_identity(map(), TrackerIdentity.t()) ::
          {:ok, term(), map()} | {:error, :no_running_agent | :ambiguous_identifier}
  def find_unique_running_key_by_identity(running, %TrackerIdentity{} = identity)
      when is_map(running) do
    identity_key = TrackerIdentity.github_key(identity)

    exact_matches =
      Enum.flat_map(running, fn
        {issue_id, entry} when is_map(entry) ->
          if running_identity_key(entry) == identity_key and not is_nil(identity_key),
            do: [{issue_id, entry}],
            else: []

        _entry ->
          []
      end)

    case exact_matches do
      [{issue_id, entry}] -> {:ok, issue_id, entry}
      [] -> {:error, :no_running_agent}
      _matches -> {:error, :ambiguous_identifier}
    end
  end

  def find_unique_running_key_by_identity(_running, _identity),
    do: {:error, :no_running_agent}

  defp unique_identifier_target(running, entry) do
    identifier = entry |> Map.get(:identifier) |> to_string()

    matches =
      Enum.count(running, fn
        {_issue_id, %{identifier: candidate}} -> to_string(candidate) == identifier
        _entry -> false
      end)

    if identifier != "" and matches == 1,
      do: {:ok, entry, identifier},
      else: {:error, :ambiguous_identifier}
  end

  defp running_identity_key(entry) do
    identity =
      Map.get(entry, :tracker_identity) ||
        case Map.get(entry, :issue) do
          %Issue{} = issue -> Issue.tracker_identity(issue)
          _issue -> nil
        end

    TrackerIdentity.github_key(identity)
  end

  @spec find_running_by_repl_pane_id(map(), term()) :: map() | nil
  def find_running_by_repl_pane_id(running, pane_id) do
    Enum.find_value(running, fn
      {_issue_id, %{repl_pane_id: ^pane_id} = entry} -> entry
      _ -> nil
    end)
  end

  @spec pop_running_entry(State.t(), term()) :: {term(), State.t()}
  def pop_running_entry(state, issue_id) do
    {Map.get(state.running, issue_id), %{state | running: Map.delete(state.running, issue_id)}}
  end

  @spec running_seconds(term(), term()) :: non_neg_integer()
  def running_seconds(%DateTime{} = started_at, %DateTime{} = now) do
    max(0, DateTime.diff(now, started_at, :second))
  end

  def running_seconds(_started_at, _now), do: 0

  # Wall-clock seconds the agent has spent *actively working*. If the
  # entry is currently paused, the clock is frozen at the moment of
  # pause; on resume `shift_started_at_by_pause/2` shifts `started_at`
  # forward so any future delta excludes the paused interval.
  @spec effective_runtime_seconds(term(), DateTime.t()) :: non_neg_integer()
  def effective_runtime_seconds(entry, %DateTime{} = now) when is_map(entry) do
    case {Map.get(entry, :started_at), Map.get(entry, :paused_at)} do
      {%DateTime{} = started_at, %DateTime{} = paused_at} ->
        running_seconds(started_at, paused_at)

      {started_at, _} ->
        running_seconds(started_at, now)
    end
  end

  def effective_runtime_seconds(_entry, _now), do: 0
  # --- Rework-attempt bound (#2422) ------------------------------------------
  #
  # The same head SHA must not re-enter `agent:rework` more than
  # `rework_attempt_limit/0` times: when rework completes and the gating signal
  # has not moved, the next routing is a stuck condition, and the bound raises
  # a single attention instead of looping. A new head SHA starts a fresh count,
  # so a genuine rework push is never affected. All helpers are nil-safe on the
  # head SHA — when the head cannot be read the bound is skipped rather than
  # refusing a rework the writer cannot key.

  @rework_attempt_limit 3

  @doc false
  @spec rework_attempt_limit() :: pos_integer()
  def rework_attempt_limit do
    case Application.get_env(:aiur, :rework_attempt_limit) do
      limit when is_integer(limit) and limit > 0 -> limit
      _ -> @rework_attempt_limit
    end
  end

  @doc false
  @spec rework_attempt_count(State.t(), String.t(), String.t() | nil) :: non_neg_integer()
  def rework_attempt_count(%State{} = state, issue_id, head_sha)
      when is_binary(issue_id) do
    if is_binary(head_sha) do
      Map.get(state.rework_attempts, {issue_id, head_sha}, 0)
    else
      0
    end
  end

  @doc false
  @spec rework_attempt_limit_reached?(State.t(), String.t(), String.t() | nil) :: boolean()
  def rework_attempt_limit_reached?(%State{} = state, issue_id, head_sha)
      when is_binary(issue_id) do
    rework_attempt_count(state, issue_id, head_sha) >= rework_attempt_limit()
  end

  @doc false
  # Records that the ticket was routed to rework for `head_sha`. Called by the
  # rework writers only after the `rework` write actually succeeded, so a failed
  # tracker write never consumes the bound.
  @spec bump_rework_attempt(State.t(), String.t(), String.t() | nil) :: State.t()
  def bump_rework_attempt(%State{} = state, issue_id, head_sha)
      when is_binary(issue_id) do
    if is_binary(head_sha) do
      count = rework_attempt_count(state, issue_id, head_sha)
      %{state | rework_attempts: Map.put(state.rework_attempts, {issue_id, head_sha}, count + 1)}
    else
      state
    end
  end

  @doc false
  @spec rework_attempt_alerted?(State.t(), String.t(), String.t()) :: boolean()
  def rework_attempt_alerted?(%State{} = state, issue_id, head_sha)
      when is_binary(issue_id) and is_binary(head_sha) do
    MapSet.member?(state.rework_attempt_alerted, {issue_id, head_sha})
  end

  @doc false
  @spec mark_rework_attempt_alerted(State.t(), String.t(), String.t()) :: State.t()
  def mark_rework_attempt_alerted(%State{} = state, issue_id, head_sha)
      when is_binary(issue_id) and is_binary(head_sha) do
    %{state | rework_attempt_alerted: MapSet.put(state.rework_attempt_alerted, {issue_id, head_sha})}
  end
end
