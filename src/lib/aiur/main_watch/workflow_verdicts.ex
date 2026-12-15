defmodule Aiur.MainWatch.WorkflowVerdicts do
  @moduledoc false
  alias Aiur.MainWatch.State

  @failing ~w(failure timed_out action_required startup_failure stale)

  @spec requirements([String.t()], [map()], [String.t()], [map()]) :: {[String.t()], map(), [String.t()], [String.t()]}
  def requirements(commits, runs, workflows, history) do
    older = Enum.reject(history, &(&1.sha in commits))

    {initial, anchor, older_requirements} =
      Enum.reduce(older, {[], [], %{}}, fn entry, {unresolved, anchor, by_sha} ->
        required = if workflows == [], do: Enum.uniq(unresolved ++ anchor ++ names(entry)), else: workflows
        next = remember(entry, unresolved)
        {next, history_anchor(entry, unresolved, next, anchor), Map.put(by_sha, entry.sha, required)}
      end)

    {unresolved, _anchor, by_sha} =
      commits
      |> Enum.reverse()
      |> Enum.reduce({initial, anchor, older_requirements}, fn sha, {unresolved, anchor, by_sha} ->
        current = Enum.filter(runs, &(&1.sha == sha))
        entries = Enum.filter(history, &(&1.sha == sha))
        unresolved = if current == [], do: unresolved, else: Enum.uniq(unresolved ++ Enum.flat_map(entries, &failed_names/1))
        names = if current == [], do: Enum.flat_map(entries, &names/1), else: Enum.map(current, & &1.name)
        required = if workflows == [], do: Enum.uniq(unresolved ++ anchor ++ names), else: workflows
        next = if current == [], do: Enum.reduce(entries, unresolved, &remember/2), else: observe(current, required, unresolved)
        anchor = if current == [], do: Enum.reduce(entries, anchor, &history_anchor(&1, unresolved, next, &2)), else: anchor
        {next, anchor, Map.put(by_sha, sha, required)}
      end)

    {retained_failures, retained_anchor} =
      Enum.reduce(history, {[], []}, fn entry, {failures, anchor} ->
        next = remember(entry, failures)
        {next, if(next == [], do: history_anchor(entry, failures, next, anchor), else: next)}
      end)

    {unresolved, by_sha, retained_failures, retained_anchor}
  end

  defp history_anchor(entry, before, [], anchor) do
    cond do
      not State.green_observation?(entry) -> anchor
      before != [] -> before
      anchor != [] -> anchor
      names(entry) != [] -> Enum.uniq(names(entry))
      true -> anchor
    end
  end

  defp history_anchor(_entry, _before, _after, anchor), do: anchor

  defp remember(entry, unresolved) do
    fingerprint = fingerprint(entry)
    failed = failed_names(entry)
    passed = for run <- fingerprint, elem(run, 5) in ~w(success neutral skipped), do: elem(run, 0)

    cond do
      failed != [] -> Enum.uniq(unresolved ++ failed)
      unresolved != [] and Enum.all?(unresolved, &(&1 in passed)) -> []
      true -> unresolved
    end
  end

  defp failed_names(entry) do
    failed = for run <- fingerprint(entry), elem(run, 5) in @failing, do: elem(run, 0)
    failed = Enum.uniq(failed ++ Map.get(entry, :failed_workflows, []))
    if failed == [] and not State.green_observation?(entry), do: names(entry), else: failed
  end

  defp observe(runs, required, unresolved) do
    latest = latest_completed(runs)
    failed = for run <- latest, run.conclusion in @failing, do: run.name
    completed = MapSet.new(latest, & &1.name)

    cond do
      failed != [] -> Enum.uniq(unresolved ++ failed)
      Enum.all?(required, &MapSet.member?(completed, &1)) -> []
      true -> unresolved
    end
  end

  defp names(entry), do: Enum.map(fingerprint(entry), &elem(&1, 0))

  defp fingerprint(entry) do
    entry
    |> Map.get(:run_fingerprint, [])
    |> List.wrap()
    |> Enum.filter(&(is_tuple(&1) and tuple_size(&1) >= 6 and elem(&1, 4) == "completed" and elem(&1, 5) not in [nil, "cancelled"]))
  end

  defp latest_completed(runs) do
    runs
    |> Enum.filter(&(&1.status == "completed" and &1.conclusion not in [nil, "cancelled"]))
    |> Enum.sort_by(&{&1.completed_at || 0, &1.id}, :desc)
    |> Enum.uniq_by(& &1.name)
  end
end
