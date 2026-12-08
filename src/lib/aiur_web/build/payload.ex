defmodule AiurWeb.Build.Payload do
  @moduledoc """
  Build board wire schema v1. Strings are raw data; scrub replaces invalid UTF-8.
  All fields defined by PayloadSchema are required unless explicitly optional.
  Unknown values are nil, never a fabricated zero. Unknown keys are rejected.

  Snapshot: v, kind, epoch, generation, now; writable, repo (url or nil), lanes,
  lane_progress (lane closed/open/total counts and observation time; incomplete figures are nil with a reason),
  lane_progress_meta (unmatched-ticket count and observation time; nil when membership is unknown),
  features, order, counts (whole-index totals or nil), sections (hist/now/plan/nq),
  history (from/more/total/undated/tz), sources (history/features/queue/agents/index/open_tickets/estimates),
  usage (authorized/locked/unavailable), daemon (state/heartbeat_at/observed_at),
  unavailable_rows (optional count of invalid rows omitted from this snapshot).
  Lane flags general/feature/temp/unsorted are optional. Feature to=nil means open.

  Rows: id, num, title, type, epic, feature, also, cx, pts, sec, ord, start, start_src, end,
  created, status, pct, agent, est, override, added, deps, children, dep_states, deps_missing, wave, qpos, cue, pr, src, was.
  Id is a decimal ticket identifier or pack:<key>/<item>. Hist requires integer end;
  plan requires cue, others require cue=nil. Percentages are 0..100, cx is 1..5,
  wave is positive or nil. Agent model is a safe slug or nil; name is a string up to 64 characters or nil.
  Titles, labels and reasons remain unescaped; the client escapes on rendering.

  | Row field | Type |
  | --- | --- |
  | id / num | positive decimal identifier / positive integer; pack:<key>/<item> / nil |
  | src / was | pack source (kind, relative path, nonnegative wave or nil) / previous pack id or nil |
  | title | raw UTF-8 string |
  | type | bug, feature, chore, docs |
  | epic / feature / also | lane key or nil / feature key or nil / feature keys |
  | cx / pts / ord | 1..5 or nil / nonnegative integer or nil / integer |
  | sec | hist, now, plan, nq |
  | start / end / created | integer milliseconds or nil; hist end must be known |
  | start_src | label, dispatch, unknown; null start always has unknown source |
  | status | done, failed, not_planned, closed, running, queued, open |
  | pct / est | 0..100 or nil / number of hours or nil |
  | agent | nil or nullable model, name, state and effort |
  | agent.state | native_question, active, error, retrying, retries, command, paused, parked, merge-queued, ci-red, paused-usage-limit, paused-decision, paused-agent, blocked, handed-off, rate-limit-fallback, or nil |
  | agent.native_hold | optional decision_id and nullable since (milliseconds); nil after release |
  | agent.pause | usage_limit_exhausted, ci_wait, or nil |
  | agent.resume_at | usage limit reset milliseconds or nil |
  | agent.effort | none, minimal, low, medium, high, xhigh, max, or nil |
  | agent.reason | capacity policy reason text (at most 400 characters) or nil |
  | override | nil or hours (number), reason (string), by (string or nil), at (ms or nil) |
  | added / deps / children | boolean / blocker identifiers / dependent identifiers |
  | dep_states / deps_missing | state per deps id / missing blocker count or nil |
  | wave / qpos | integer or nil (positive on plan) / nonnegative integer or nil |
  | cue | plan-only held (string or nil), promoted (ms or nil), wait (int or nil) |
  | cue flags | waitAny and blockedChain booleans; optional unknown boolean |
  | dispatch_wait | optional dispatch hold kind, owner, since and release text (at most 400 characters) |
  | cue.capacity | optional capacity policy waiting text (at most 400 characters) or nil |
  | cue.failed | nil or positive integer by and positive integer blocks list |
  | pr | nil or positive integer num, open/merged/closed state and optional nullable ci stage |

  Lanes require key/label strings, numeric hue and an icon name; optional svg,
  general/temp/unsorted are booleans, optional feature is a string. Features require key/label,
  numeric hue, icon, nullable summary/wave, epic keys
  and nullable from/to milliseconds. Required stats is an object or nil when unavailable.
  Stats carries total/done/done_min, pct/pct_min, orig/added, baseline, spark, also
  and reasons (complexity/no_weight/progress/status). Unknown done and percentages
  stay nil; percentage bounds are integers in 0..100. Order and every row membership reference
  must resolve. Counts cover every ordered lane or the whole block is nil.

  History requires nullable from/total/undated, boolean more and string tz.
  Sources each require state (ok/stale/incomplete/unavailable/disabled), nullable
  observed_at milliseconds and nullable reason text. Open tickets also allow unsupported
  and require truncated (boolean). Daemon requires state
  (live/stale/offline/unknown) and nullable heartbeat_at/observed_at milliseconds.

  Authorized usage requires observed_at (ms or nil), apis and providers. Each
  usage row requires name, nullable logo/mono/tag strings, nullable numeric hue,
  nullable string accounts, nullable session/weekly windows, nullable credits,
  and boolean none. Windows optionally include `resets` aligned with account names and `acc`. Windows require nullable 0..100 `acc` values representing
  percent remaining, nullable `reset_at`
  milliseconds and nullable string win. Optional row fields carry lines (tagged
  windows with tip pairs and nullable hold_until), icon, stale, observed_at,
  snapshot_observed_at, note and unreadable (usage cannot be read; note is the
  reason). Windows may carry `notes` (per-account unread reasons) and lines may
  carry `usd` (a prepaid balance shown instead of a reset). Credits require nullable pct, string left and
  two-string tip pairs. Unavailable usage requires observed_at and reason.
  Locked usage requires only state/accessible_name/authentication_path/reason.
  Repo is nil or a url string; writable is boolean. Capacity requires positive max or nil,
  observed_at milliseconds or nil and nullable stale boolean; it follows the runtime agent cap.

  Diff: envelope plus upsert/remove/set. Set replaces whole blocks, never merges
  deeply; history_meta is translated to the socket's history block. Hist upserts
  before history.from are excluded. Earlier: envelope without now plus rows/history.
  Error: v/kind/reason (invalid_params/unavailable/read_only/not_found/throttled).
  Ticket replies can carry the focused issue's lifecycle_status independently of the row.
  The optional remaining_work block holds the deferred count and IDs excluded from the Build header.

  Epoch identifies a LiveView process; generation advances once per diff, twice
  for an index restart. Snapshots do not increment it. Source index_generation
  is private and excluded from the wire. Locked usage contains only access copy.
  Additive fields land with their producer, schema and fixture; breaking meaning,
  removal or renaming bumps the version. No HTML is carried by board messages.
  """
  alias AiurWeb.Build.{PayloadSchema, PayloadValidator}
  @version 1
  @row_fields PayloadSchema.row() |> Map.keys() |> Enum.reject(&(&1 in PayloadSchema.row_optional())) |> Enum.map(&String.to_atom/1)

  @spec snapshot(map(), String.t(), non_neg_integer()) :: map()
  def snapshot(data, epoch, generation) do
    data
    |> scrub()
    |> pack_icons()
    |> Map.drop(["index_generation", "v", "kind", "epoch", "generation"])
    |> Map.merge(envelope("snapshot", epoch, generation))
  end

  @spec diff(map(), String.t(), non_neg_integer(), map() | nil) :: map()
  def diff(changes, epoch, generation, history) do
    changes = scrub(changes)
    upsert = Enum.reject(changes["upsert"], &outside_window?(&1, history))
    set = changes["set"] |> history_set(history) |> pack_icons()
    envelope("diff", epoch, generation) |> Map.merge(%{"now" => changes["now"], "upsert" => upsert, "remove" => changes["remove"], "set" => set})
  end

  @spec earlier(map(), String.t(), non_neg_integer()) :: map()
  def earlier(page, epoch, generation), do: page |> scrub() |> Map.merge(envelope("earlier", epoch, generation))

  @spec ticket(map() | nil, String.t(), non_neg_integer()) :: map()
  def ticket(row, epoch, generation) do
    message = envelope("ticket", epoch, generation)

    if row == nil do
      message
    else
      message
      |> Map.put("row", scrub(row))
      |> Map.put("lifecycle_status", Map.get(row, :lifecycle_status, row["lifecycle_status"]))
    end
  end

  @spec error(atom()) :: map()
  def error(reason), do: %{"v" => @version, "kind" => "error", "reason" => Atom.to_string(reason)}

  @spec row(map()) :: {:ok, map()} | {:error, {:missing, atom() | String.t()}}
  def row(map) do
    Enum.reduce_while(@row_fields, {:ok, map}, fn key, acc ->
      with :error <- Map.fetch(map, key), :error <- Map.fetch(map, Atom.to_string(key)) do
        {:halt, {:error, {:missing, missing_key(map, key)}}}
      else
        {:ok, _value} -> {:cont, acc}
      end
    end)
  end

  @spec validate(map()) :: :ok | {:error, [{String.t(), atom()}]}
  def validate(message) when is_map(message), do: message |> scrub() |> PayloadValidator.validate()
  def validate(_message), do: {:error, [{"", :type}]}

  @spec scrub(term()) :: term()
  # Shared presentation metadata stays internal to the index, outside schema v1.
  def scrub(%{num: _} = row),
    do: row |> Map.drop([:general_epics, :priority, :lane, :dependency_ready, :lifecycle_status, :remaining_work]) |> Map.new(fn {key, child} -> {scrub_key(key), scrub(child)} end)

  def scrub(value) when is_binary(value), do: String.replace_invalid(value)
  def scrub(value) when is_list(value), do: Enum.map(value, &scrub/1)
  def scrub(value) when is_map(value), do: Map.new(value, fn {key, child} -> {scrub_key(key), scrub(child)} end)
  def scrub(value) when is_atom(value) and value not in [nil, true, false], do: Atom.to_string(value)
  def scrub(value), do: value

  @spec bytes(map()) :: non_neg_integer()
  def bytes(message), do: IO.iodata_length(Jason.encode_to_iodata!(message))

  defp envelope(kind, epoch, generation), do: %{"v" => @version, "kind" => kind, "epoch" => epoch, "generation" => generation}
  defp scrub_key(key) when is_atom(key), do: Atom.to_string(key)
  defp scrub_key(key), do: scrub(key)
  defp missing_key(map, key), do: if(Enum.any?(Map.keys(map), &is_atom/1), do: key, else: Atom.to_string(key))
  defp outside_window?(%{"sec" => "hist", "end" => time}, %{"from" => from}) when is_integer(time) and is_integer(from), do: time < from
  defp outside_window?(_row, _history), do: false
  defp history_set(%{"history_meta" => meta} = set, history) when is_map(meta) and is_map(history), do: set |> Map.delete("history_meta") |> Map.put("history", Map.merge(history, meta))
  defp history_set(%{"history_meta" => meta} = set, nil) when is_map(meta), do: Map.delete(set, "history_meta")
  defp history_set(set, _history), do: set

  defp pack_icons(blocks) when is_map(blocks) do
    {lanes, lane_icons} = take_icons(blocks["lanes"] || %{})
    {features, feature_icons} = take_icons(blocks["features"] || %{})
    icons = Map.merge(lane_icons, feature_icons)

    blocks
    |> maybe_put("lanes", lanes, Map.has_key?(blocks, "lanes"))
    |> maybe_put("features", features, Map.has_key?(blocks, "features"))
    |> compact_progress_metadata()
    |> maybe_put("icons", icons, map_size(icons) > 0)
  end

  defp pack_icons(blocks), do: blocks

  defp take_icons(items) when is_map(items) do
    Enum.reduce(items, {%{}, %{}}, fn
      {key, %{"svg" => svg, "icon" => icon} = item}, {items, icons} when is_binary(svg) and is_binary(icon) ->
        {Map.put(items, key, Map.delete(item, "svg")), Map.put(icons, icon, svg)}

      {key, item}, {items, icons} ->
        {Map.put(items, key, item), icons}
    end)
  end

  defp take_icons(items), do: {items, %{}}

  # Feature progress repeats icon metadata already carried by its lane. Keep it
  # in the internal index, but send one copy over the socket.
  defp compact_progress_metadata(
         %{
           "feature_progress" => %{"features" => progress} = feature_progress,
           "lanes" => lanes,
           "features" => features
         } = blocks
       )
       when is_map(progress) and is_map(lanes) and is_map(features) do
    compacted = Map.new(progress, &compact_progress_entry(&1, lanes, features, feature_progress))

    put_in(blocks, ["feature_progress", "features"], compacted)
  end

  defp compact_progress_metadata(blocks), do: blocks

  defp compact_progress_entry({key, item}, lanes, features, feature_progress) when is_map(item) do
    lane = Map.get(lanes, key, %{})
    feature_key = if is_map(lane), do: Map.get(lane, "feature"), else: nil
    feature = Map.get(features, feature_key, %{})

    item =
      item
      |> drop_matching_fields(lane, ~w(icon summary wave))
      |> drop_matching_field("feature", lane, "feature")
      |> drop_matching_field("label", feature, "label")
      |> drop_matching_field("observed_at", feature_progress, "observed_at")
      |> drop_matching_field("plan_version", feature_progress, "plan_version")

    {key, item}
  end

  defp compact_progress_entry(entry, _lanes, _features, _feature_progress), do: entry

  defp drop_matching_fields(item, source, fields),
    do: Enum.reduce(fields, item, &drop_matching_field(&2, &1, source, &1))

  defp drop_matching_field(item, field, source, source_field) do
    if is_map(source) and Map.has_key?(source, source_field) and Map.get(item, field) == Map.get(source, source_field),
      do: Map.delete(item, field),
      else: item
  end

  defp maybe_put(map, key, value, true), do: Map.put(map, key, value)
  defp maybe_put(map, _key, _value, false), do: map
end
