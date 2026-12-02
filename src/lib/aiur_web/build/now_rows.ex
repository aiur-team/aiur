defmodule AiurWeb.Build.NowRows do
  @moduledoc """
  Pure projection of a Units catalog into agent-owned Now-band facts.
  Finished, replacement, unjoinable, lifetime-latched and other-repository rows
  are excluded; live and retrying rows remain, without a cap. Lifetime-latched
  retries have exhausted their agent attempts and no longer belong in Now.

  State precedence (first match wins):

  | Units condition | State |
  | --- | --- |
  | Held native question | native_question |
  | Error work state or UnitsPolicy stuck | error |
  | Retry backoff | retrying |
  | Positive integer command count or waiting for human | command |
  | Provider usage limit pause | usage_limited |
  | CI wait | ci_wait |
  | Other paused non-reserving reason or GitHub budget hold | parked |
  | UnitsPolicy paused | paused |
  | Live and starting, allocated or working | active |
  | Anything else | nil |

  Unknown model, state, effort, progress and session start remain nil.
  Source freshness comes from this same catalog, never a separate clock or probe.
  """
  alias Aiur.BuildOrder.{ProgressRenderer, SourceFreshness}
  alias Aiur.Orchestrator.State
  alias Aiur.Projections.UnitsPolicy
  alias Aiur.TrackerIdentity
  alias AiurWeb.Build.Freshness
  alias AiurWeb.OperatorControlCenter.UnitsPresentation

  @type now_facts :: %{
          id: String.t(),
          num: pos_integer(),
          sec: String.t(),
          status: String.t(),
          ord: integer(),
          start: integer() | nil,
          start_src: String.t(),
          pct: 0..100 | nil,
          progress_freshness: String.t(),
          pr: map() | nil,
          priority: pos_integer() | nil,
          lane: String.t() | nil,
          agent: %{
            optional(:workspace_hook) => %{name: String.t(), since: integer()},
            model: String.t() | nil,
            name: String.t() | nil,
            state: String.t() | nil,
            pause: String.t() | nil,
            resume_at: integer() | nil,
            effort: String.t() | nil
          }
        }
  @type source_block :: %{
          required(:state) => String.t(),
          required(:observed_at) => integer() | nil,
          required(:reason) => String.t() | nil,
          optional(:stale_after_ms) => pos_integer()
        }

  @spec build(term(), keyword()) :: %{rows: %{String.t() => now_facts()}, source: source_block()}
  def build(catalog, opts \\ []) do
    case repository(Keyword.get(opts, :repository)) do
      nil -> unavailable("repository_unknown")
      repo -> project(catalog, repo, Keyword.get(opts, :todo_ids, MapSet.new()), Keyword.get(opts, :pr_facts, %{}))
    end
  end

  defp project(%{status: status, snapshot: %{rows: rows} = snapshot} = catalog, repo, todo_ids, pr_facts)
       when status in [:ready, :empty, :stale] and is_list(rows) do
    source = %{
      state: if(status == :stale, do: "stale", else: "ok"),
      observed_at: get_in(snapshot, [:freshness, :status]) |> observed_at() |> SourceFreshness.ms(),
      stale_after_ms: Freshness.snapshot_tolerance_ms(),
      reason:
        cond do
          status == :stale -> "fleet_stale"
          catalog[:truncated?] == true -> "membership_truncated"
          true -> nil
        end
    }

    projected =
      rows
      |> Enum.map(&mark_todo_starting(&1, todo_ids))
      |> Enum.filter(&band?(&1, repo))
      |> Map.new(&{&1.identity.identifier, facts(&1, Map.get(pr_facts, &1.identity.identifier))})

    %{rows: projected, source: source}
  end

  defp project(_catalog, _repo, _todo_ids, _pr_facts), do: unavailable("fleet_unavailable")
  defp unavailable(reason), do: %{rows: %{}, source: %{state: "unavailable", observed_at: nil, reason: reason}}
  defp observed_at(%{observed_at: time}), do: time
  defp observed_at(_freshness), do: nil

  defp repository({owner, repo}) when is_binary(owner) and is_binary(repo) do
    parts = Enum.map([owner, repo], &String.trim/1)
    if Enum.all?(parts, &(&1 != "" and not String.contains?(&1, "/"))), do: Enum.map(parts, &String.downcase/1), else: nil
  end

  defp repository(_repo), do: nil

  defp band?(%{identity: identity} = row, repo) do
    TrackerIdentity.joinable?(identity) and repository({identity.owner, identity.repository}) == repo and
      not UnitsPolicy.condition?(:finished, row) and row[:replacement_boundary?] != true and
      (UnitsPolicy.in_scope?(row, :live) or get_in(row, [:runtime, :bucket]) == :retrying) and
      not todo_starting?(row) and
      get_in(row, [:reasons, :waiting]) != :latched_lifetime
  end

  defp band?(_row, _repo), do: false

  defp facts(row, pr) do
    num = String.to_integer(row.identity.identifier)
    family = UnitsPresentation.agent_family(row)

    start = SourceFreshness.ms(get_in(row, [:timestamps, :started_at]))

    %{
      id: row.identity.identifier,
      num: num,
      sec: "now",
      status: status(row),
      ord: num,
      start: start,
      # The session start is the agent's dispatch; an unknown start has an unknown source (MP-E8-C4-T04).
      start_src: if(start, do: "dispatch", else: "unknown"),
      pct: pct(row),
      progress_freshness: progress_freshness(row),
      progress_observed_at: progress_observed_at(row),
      pr: pr,
      priority: priority(row[:priority]),
      lane: lane(row[:build_lane]),
      agent: %{
        model: model(family),
        name: UnitsPresentation.agent_label(family),
        state: agent_state(row),
        native_hold: native_hold(row),
        pause: pause_state(row),
        resume_at: resume_at(row),
        effort: effort(row[:effort]),
        # Why the capacity policy chose this source, or why none is authorized (#7892).
        reason: if(is_binary(row[:capacity_reason]), do: String.slice(row[:capacity_reason], 0, 400))
      }
    }
    |> put_workspace_hook(workspace_hook(row))
  end

  defp put_workspace_hook(facts, nil), do: facts
  defp put_workspace_hook(facts, hook), do: put_in(facts, [:agent, :workspace_hook], hook)

  defp workspace_hook(%{runtime: %{workspace_hook: %{name: name, started_at: %DateTime{} = started_at}}}),
    do: %{name: name, since: SourceFreshness.ms(started_at)}

  defp workspace_hook(_row), do: nil

  defp native_hold(row) do
    case get_in(row, [:reasons, :native_hold]) do
      %{decision_id: id} = hold when is_binary(id) and id != "" -> %{decision_id: id, since: SourceFreshness.ms(hold[:since])}
      _ -> nil
    end
  end

  defp agent_state(row) do
    primary_state(row) || fallback_state(row)
  end

  defp primary_state(row) do
    waiting = get_in(row, [:reasons, :waiting])

    cond do
      native_hold(row) != nil -> "native_question"
      is_binary(runtime_reason_state(row)) -> runtime_reason_state(row)
      error?(row) -> if(retrying?(row), do: "retrying", else: "error")
      command?(row[:open_command_count], waiting) -> "command"
      true -> nil
    end
  end

  defp fallback_state(row) do
    paused? = UnitsPolicy.condition?(:paused, row)
    pause = get_in(row, [:reasons, :pause])
    work_state = get_in(row, [:runtime, :work_state])

    cond do
      todo_starting?(row) -> "queued"
      is_binary(runtime_reason_state(row)) -> runtime_reason_state(row)
      pause_state(paused?, pause) -> pause_state(paused?, pause)
      UnitsPolicy.in_scope?(row, :live) and work_state in [:starting, :allocated, :working] -> "active"
      true -> nil
    end
  end

  defp todo_starting?(row), do: get_in(row, [:runtime, :todo_starting?]) == true

  defp mark_todo_starting(row, todo_ids) do
    identity = Map.get(row, :identity)

    todo_starting? =
      get_in(row, [:runtime, :work_state]) == :starting and is_nil(workspace_hook(row)) and
        is_map(identity) and MapSet.member?(todo_ids, Map.get(identity, :identifier))

    update_in(row, [:runtime], &Map.put(&1, :todo_starting?, todo_starting?))
  end

  defp pause_state(row) do
    case get_in(row, [:reasons, :pause]) do
      :usage_limit_exhausted -> "usage_limit_exhausted"
      :ci_wait -> "ci_wait"
      _reason -> nil
    end
  end

  defp pause_state(false, _pause), do: nil
  defp pause_state(true, :usage_limit_exhausted), do: "usage_limited"
  defp pause_state(true, :ci_wait), do: "ci_wait"

  defp pause_state(true, pause) do
    if State.non_reserving_pause_reason?(pause) or pause == :github_budget_hold, do: "parked", else: "paused"
  end

  defp resume_at(row) do
    if get_in(row, [:reasons, :pause]) == :usage_limit_exhausted do
      SourceFreshness.ms(get_in(row, [:runtime, :usage_limit_reset_at]))
    end
  end

  defp retrying?(row), do: get_in(row, [:runtime, :bucket]) == :retrying
  defp error?(row), do: retrying?(row) or get_in(row, [:runtime, :work_state]) == :error or UnitsPolicy.condition?(:stuck, row)

  defp runtime_reason_state(row) do
    # The first reason label's suffix, whatever the configured prefix.
    with label when is_binary(label) <- UnitsPresentation.reason_label(row),
         [first | _] <- String.split(label, ","),
         [_prefix, suffix] <- String.split(first, ":", parts: 2),
         do: suffix,
         else: (_ -> nil)
  end

  defp status(row) do
    state_labels = agent_state(row) |> to_string() |> String.split(",")

    cond do
      retrying?(row) or "agent:retrying" in state_labels -> "queued"
      error?(row) or "agent:error" in state_labels -> "failed"
      true -> "running"
    end
  end

  defp command?(count, waiting), do: (is_integer(count) and count > 0) or waiting == :waiting_for_human

  defp model(family) when is_atom(family) and not is_nil(family) do
    key = Atom.to_string(family)
    if Regex.match?(~r/^[a-z0-9][a-z0-9._-]{0,31}$/, key), do: key, else: nil
  end

  defp model(_family), do: nil
  defp effort(value) when is_atom(value), do: effort(Atom.to_string(value))
  defp effort(value) when value in ~w(none minimal low medium high xhigh max), do: value
  defp effort(_value), do: nil
  # The Units reading becomes the RootSummary progress contract and is rendered
  # by ProgressRenderer; an unknown or out-of-range reading stays unknown (nil).
  defp pct(row), do: row |> progress_contract() |> ProgressRenderer.json() |> Map.fetch!("progress")

  defp progress_observed_at(%{progress: progress}) when is_map(progress),
    do: Map.get(progress, :observed_at) |> SourceFreshness.ms()

  defp progress_observed_at(_row), do: nil

  defp progress_contract(%{progress: %{status: :known, percent: value}}) when is_number(value) and value >= 0 and value <= 100,
    do: %{progress: round(value), progress_resolution: :resolved}

  defp progress_contract(%{progress_percent: value, progress_freshness: freshness})
       when is_number(value) and value >= 0 and value <= 100 and freshness in [:fresh, :stale],
       do: %{progress: round(value), progress_resolution: :resolved}

  defp progress_contract(_row), do: %{progress: nil, progress_resolution: :unknown}

  defp progress_freshness(row) do
    progress = if is_map(row[:progress]), do: row.progress, else: %{}
    hint = progress[:freshness] || row[:progress_freshness]
    if not is_nil(pct(row)) and hint in [:fresh, :stale, "fresh", "stale"], do: to_string(hint), else: "unknown"
  end

  defp priority(value) when is_integer(value) and value > 0, do: value
  defp priority(_value), do: nil
  defp lane(value) when is_binary(value) and value != "", do: value
  defp lane(_value), do: nil
end
