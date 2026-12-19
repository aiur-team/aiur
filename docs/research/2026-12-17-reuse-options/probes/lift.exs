# Run in a disposable standalone BEAM process. No live services or writes.
# The only fake module stops the escalation branch before any external effect.
defmodule Aiur.LandingWatch.Journal do
  def claim_flake("quarantine-expiry-escalation :: #8464", _opts), do: {:ok, :already_claimed}
end

Code.compiler_options(no_warn_undefined: :all)
for name <- ~w(test_quarantine landing_watch/quarantine_dir landing_watch/quarantine_nightly_results landing_watch/quarantine_lifter) do
  Code.require_file("src/lib/aiur/#{name}.ex")
end

[reference] = System.argv()
pairs =
  for line <- File.stream!(reference) do
    [key, value] = String.split(line)
    true = value in ["true", "false"]
    {key, value == "true"}
  end
125 = length(pairs)
oracle = Map.new(pairs)
125 = map_size(oracle)
["000"] = for {key, true} <- pairs, do: key

rows = File.read!("src/test/quarantine.d/8464.txt")
{:ok, [a, b]} = Aiur.TestQuarantine.parse(rows)
true = a.ticket == b.ticket and a.ticket == "#8464" and a.name != b.name

# Model the aggregate evidence shape that QuarantineNightlyResults produces.
night = fn
  4 -> %{fallback: :unknown, failures: %{}}
  code ->
    failed = Enum.at([[], [a], [b], [a, b]], code)
    failures = Map.new(failed, fn e -> {e.module <> " :: " <> e.name, :failure} end)
    %{fallback: :success, failures: failures}
end

check = fn runs, contents ->
  result = Aiur.LandingWatch.QuarantineLifter.lift_expired(
    today: ~D[2026-12-19],
    test_quarantine_contents_fun: fn _ -> {:ok, contents} end,
    nightly_quarantine_results_fun: fn _ -> {:ok, runs} end,
    quarantine_lift_fun: fn 8464, _ -> {:error, :would_propose_ticket_lift} end
  )
  case result do
    :ok -> false
    {:error, :would_propose_ticket_lift} -> true
  end
end

reversed = rows |> String.split("\n", trim: true) |> Enum.reverse() |> Enum.join("\n")
results =
  for i <- 0..4, j <- 0..4, k <- 0..4 do
    key = "#{i}#{j}#{k}"
    runs = Enum.map([i,j,k], night)
    observed = check.(runs, rows)
    ^observed = check.(runs, reversed)
    {key, Map.fetch!(oracle, key), observed}
  end

mismatches = for {key, expected, observed} <- results, expected != observed, do: key
IO.inspect(Enum.frequencies_by(results, fn {_, expected, observed} -> {expected, observed} end),
  label: "{whole-file reference, V0 callback}")
IO.inspect(mismatches, label: "disagreements")
# Pin this historical comparison. Inspect a changed result before updating.
~w(001 002 010 011 020 022 100 101 110 111 200 202 220 222) = mismatches
