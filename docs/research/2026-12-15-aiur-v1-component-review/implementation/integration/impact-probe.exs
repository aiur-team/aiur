# Offline research only. Use the V0 counters on the parked V1 graph.
# Hypothetical deliveries below are inputs to arithmetic, never tracker writes.
base = Path.expand("../../../../../src/lib/aiur", __DIR__)
Code.require_file("start_trigger/critical_path.ex", base)
Code.require_file("build_queue/ordering.ex", base)
alias Aiur.BuildQueue.Ordering

%{"tickets" => tickets} = Path.expand("../graph.json", __DIR__) |> File.read!() |> :json.decode()
ids = Map.new(tickets, &{&1["id"], &1["tracker"]})

requires =
  Map.new(tickets, fn ticket ->
    {ticket["tracker"], MapSet.new(ticket["depends_on"], &Map.fetch!(ids, &1))}
  end)

edges =
  for {child, parents} <- requires,
      parent <- parents,
      do: %{prerequisite: parent, dependent: child}

285 = map_size(requires)
383 = length(edges)

# Research model only. Rows are validated, one per dependent. Each target
# already names a scoped ticket generation and its agreed release milestone.
# The plan replay below uses one repo, generation and milestone, hence integer keys.
impact = fn
  %{complete: true, revision: revision, targets: targets, rows: rows} ->
    counts = Map.new(targets, &{&1, 0})

    scores =
      Enum.reduce(rows, counts, fn
        {_id, true, unmet}, acc ->
          case Enum.uniq(unmet) do
            [target] -> Map.update!(acc, target, &(&1 + 1))
            _ -> acc
          end

        {_id, false, _}, acc ->
          acc
      end)

    {revision, scores}

  _ ->
    :unavailable
end

# Check repository, generation and milestone identity, a hold-only change and replay.
a = {"repo-a", 1, 2, "merge"}
b = {"repo-b", 1, 2, "merge"}

paused = %{
  complete: true,
  revision: "r1",
  targets: [a, b],
  rows: [
    {"held", false, [a]},
    {"join", true, [a, b]},
    {"ready", true, []},
    {"other", true, [b, b]}
  ]
}

resumed = %{paused | revision: "r2", rows: [{"held", true, [a]} | tl(paused.rows)]}
first_result = {"r1", %{a => 0, b => 1}}
both = %{paused | revision: "r0", rows: [{"held", false, [a, b]} | tl(paused.rows)]}
true = impact.(both) == {"r0", %{a => 0, b => 1}}
^first_result = impact.(paused)
true = impact.(resumed) == {"r2", %{a => 1, b => 1}}
^first_result = impact.(paused)
:unavailable = impact.(%{paused | complete: false})
{"r1", scores} = first_result
:error = Map.fetch(scores, {"repo-a", 1, 1, "merge"})
:error = Map.fetch(scores, {"repo-a", 1, 2, "pr_open"})

# Independent check against a slow difference of two ready sets.
# For this structural replay assume all other gates pass.
ready = fn done ->
  for {child, parents} <- requires,
      child not in done,
      MapSet.subset?(parents, done),
      into: MapSet.new(),
      do: child
end

compare = fn delivered ->
  done = MapSet.new(delivered)
  true = Enum.all?(done, &MapSet.subset?(Map.fetch!(requires, &1), done))
  open = Map.keys(requires) -- delivered
  reach = Ordering.downstream_open(edges, open)
  before = ready.(done)
  rows = for id <- open, do: {id, true, MapSet.difference(requires[id], done) |> MapSet.to_list()}
  snapshot = %{complete: true, revision: delivered, targets: open, rows: rows}
  {^delivered, counts} = impact.(snapshot)

  reversed_rows =
    for {id, allowed, unmet} <- Enum.reverse(rows), do: {id, allowed, Enum.reverse(unmet)}

  reversed = %{snapshot | targets: Enum.reverse(open), rows: reversed_rows}
  peer = Task.async(fn -> impact.(reversed) end)
  {^delivered, ^counts} = Task.await(peer)

  for id <- open do
    released = MapSet.difference(ready.(MapSet.put(done, id)), before)
    true = Map.fetch!(counts, id) == MapSet.size(released)
  end

  IO.puts(
    "Checked #{map_size(counts)} targets against ready-set differences and reversed inputs."
  )

  for id <- [9076, 9061] do
    true = id in before
    direct = Enum.count(edges, &(&1.prerequisite == id and &1.dependent in open))
    after_delivery = ready.(MapSet.put(done, id))
    released = MapSet.difference(after_delivery, before) |> Enum.sort()
    {id, direct, Map.fetch!(reach, id), released}
  end
end

first = [9073, 9074, 9075]
second = first ++ [9116, 9117, 9118, 9137, 9138, 9259, 9260]

for {delivered, expected} <- [{first, []}, {second, [9119, 9139, 9261]}] do
  rows = compare.(delivered)
  [{9076, 17, 34, ^expected}, {9061, 2, 22, [9062, 9063]}] = rows

  IO.inspect(rows,
    label: "Ticket, direct, V0 reach, newly ready after #{length(delivered)} deliveries"
  )
end

# Two eligible final checks share one serial verification resource.
# A takes four ticks, B takes one. Each released child has independent capacity.
# Only the order of the checks varies within a pair. No actual time is measured.
finish = fn order, tails ->
  {_, finishes} =
    Enum.reduce(order, {0, []}, fn key, {time, finished} ->
      at = time + Map.fetch!(%{a: 4, b: 1}, key)
      children = Enum.map(Map.fetch!(tails, key), &(&1 + at))
      {at, [at | children] ++ finished}
    end)

  {Enum.max(finishes), Enum.sum(finishes), length(finishes)}
end

for {tails, expected} <- [
      {%{a: [5, 5, 5], b: []}, {{10, 36, 5}, {9, 36, 5}}},
      {%{a: [1, 1, 1], b: [9]}, {{10, 34, 6}, {14, 38, 6}}}
    ] do
  results = {finish.([:b, :a], tails), finish.([:a, :b], tails)}
  IO.inspect(results, label: "B first vs A first (last tick, total completion ticks, tickets)")
  ^expected = results
end
