defmodule Aiur.TestQuarantineTest do
  use ExUnit.Case, async: true

  alias Aiur.TestQuarantine
  alias Aiur.TestQuarantine.Detector

  test "parses comments, exact test names, and ticket provenance" do
    source = "# test, name, ticket, expiry\nAiur.ExampleTest\tkeeps the exact name\t#42\t2026-12-31\n"

    assert {:ok, [%{module: "Aiur.ExampleTest", name: "keeps the exact name", ticket: "#42", expires: ~D[2026-12-31]}]} =
             TestQuarantine.parse(source)
  end

  test "rejects malformed entries with their source line" do
    assert {:error, {:invalid_quarantine_entry, 2}} = TestQuarantine.parse("# valid comment\nnot a valid row\n")
  end

  test "rejects malformed expiry dates with a clear source line" do
    assert {:error, {:invalid_quarantine_entry, 1, "expected module, name, ticket, and YYYY-MM-DD expiry"}} =
             TestQuarantine.parse("Aiur.ExampleTest\tkeeps the exact name\t#42\t2026-13-40\n")
  end

  test "accepts any Elixir module name, top-level test modules included, and rejects non-aliases" do
    assert {:ok, [%{module: "AiurEngineTest"}, %{module: "Mix.Tasks.FooTest"}]} =
             TestQuarantine.parse("AiurEngineTest\tengine exports\t#8884\t2026-12-31\nMix.Tasks.FooTest\t*\t#1\t2026-12-31\n")

    for module <- ["aiur_engine_test", "Aiur.lower", "Aiur..Test", ".AiurTest", "Aiur Test"] do
      assert {:error, {:invalid_quarantine_entry, 1, _}} = TestQuarantine.parse("#{module}\tname\t#1\t2026-12-31\n")
    end
  end

  test "module wildcard is valid only in the test name field" do
    assert {:ok, [%{module: "Aiur.ExampleTest", name: "*"}]} =
             TestQuarantine.parse("Aiur.ExampleTest\t*\t#42\t2026-12-31\n")

    assert {:error, {:invalid_quarantine_entry, 1, _}} =
             TestQuarantine.parse("*\tkeeps the exact name\t#42\t2026-12-31\n")
  end

  @tag :tmp_dir
  test "a quarantine directory reads one file per ticket and rejects a row filed under another ticket", %{tmp_dir: dir} do
    File.write!(Path.join(dir, "42.txt"), "Aiur.ATest\talpha\t#42\t2026-12-31\nAiur.ATest\tbeta\t#42\t2026-12-31\n")
    File.write!(Path.join(dir, "7.txt"), "# comment\nAiur.ZTest\t*\t7\t2026-12-31\n")
    File.write!(Path.join(dir, "README.md"), "not a row\n")

    assert {:ok, entries} = TestQuarantine.read_dir(dir)
    assert Enum.map(entries, &{&1.module, &1.name, &1.ticket}) == [{"Aiur.ATest", "alpha", "#42"}, {"Aiur.ATest", "beta", "#42"}, {"Aiur.ZTest", "*", "7"}]
    assert {:ok, []} = TestQuarantine.read_dir(Path.join(dir, "missing"))

    File.write!(Path.join(dir, "8.txt"), "Aiur.BTest\tgamma\t#9\t2026-12-31\n")
    assert {:error, {:ticket_does_not_match_file, path}} = TestQuarantine.read_dir(dir)
    assert Path.basename(path) == "8.txt"

    File.write!(Path.join(dir, "8.txt"), "Aiur.BTest\tgamma\n")
    assert {:error, {_path, {:invalid_quarantine_entry, 1}}} = TestQuarantine.read_dir(dir)
  end

  test "the checked-in quarantine directory parses with sorted rows per file, owner tickets and expiries" do
    test_root = Path.join(File.cwd!(), "test")
    assert {:ok, entries} = TestQuarantine.read_dir(Path.join(test_root, "quarantine.d"))

    identities = Enum.map(entries, &TestQuarantine.sort_key/1)
    assert length(identities) == length(Enum.uniq(identities))

    for {_ticket, rows} <- Enum.group_by(entries, & &1.ticket) do
      keys = Enum.map(rows, &TestQuarantine.sort_key/1)
      assert keys == Enum.sort(keys)
    end

    assert Enum.all?(entries, &(&1.ticket =~ ~r/^#?[1-9][0-9]*$/))
    assert Enum.all?(entries, &match?(%Date{}, &1.expires))

    test_modules = test_root |> Path.join("**/*_test.exs") |> Path.wildcard() |> test_module_names()

    assert Enum.all?(entries, &MapSet.member?(test_modules, &1.module))
  end

  test "sorted insertion places a row in the middle and produces a valid sorted list" do
    fixture = "# fixture\nAiur.ATest\talpha\t#1\t2026-12-31\nAiur.ZTest\tomega\t#2\t2026-12-31\n"
    inserted = "Aiur.MTest\tmiddle\t#3\t2026-12-31"

    result = TestQuarantine.insert_sorted(fixture, inserted)
    assert {:ok, entries} = TestQuarantine.parse(result)
    identities = Enum.map(entries, &TestQuarantine.sort_key/1)

    assert identities == [{"Aiur.ATest", "alpha"}, {"Aiur.MTest", "middle"}, {"Aiur.ZTest", "omega"}]
    assert identities == Enum.sort(identities)
  end

  test "sorted insertion preserves blank lines in the quarantine list" do
    fixture = "# fixture\nAiur.ATest\talpha\t#1\t2026-12-31\n\nAiur.ZTest\tomega\t#2\t2026-12-31\n"
    inserted = "Aiur.MTest\tmiddle\t#3\t2026-12-31"

    assert TestQuarantine.insert_sorted(fixture, inserted) ==
             "# fixture\nAiur.ATest\talpha\t#1\t2026-12-31\n\nAiur.MTest\tmiddle\t#3\t2026-12-31\nAiur.ZTest\tomega\t#2\t2026-12-31\n"
  end

  test "filters exclude synthetic plain, described, and special-character test names" do
    entries = [
      %{module: "Aiur.ExampleTest", name: "plain synthetic test", ticket: "#1"},
      %{module: "Aiur.ExampleTest", name: "synthetic describe described test", ticket: "#2"},
      %{module: "Aiur.ExampleTest", name: ~s(synthetic handles [brackets] and "quotes"), ticket: "#3"},
      %{module: "Aiur.ExampleWildcardTest", name: "*", ticket: "#4"}
    ]

    filters = TestQuarantine.filters(entries)

    for name <- [
          "test plain synthetic test",
          "test synthetic describe described test",
          ~s(test synthetic handles [brackets] and "quotes")
        ] do
      assert {:excluded, "due to test filter"} =
               ExUnit.Filters.eval([], filters, %{module: Aiur.ExampleTest, test: String.to_atom(name)}, :test)
    end

    assert {:excluded, "due to module filter"} =
             ExUnit.Filters.eval([], filters, %{module: Aiur.ExampleWildcardTest, test: :"test any name"}, :test)
  end

  test "test helper wires parsed quarantine rows into ExUnit exclusions" do
    path = Path.join([File.cwd!(), "test", "quarantine.d"])
    assert {:ok, entries} = TestQuarantine.read_dir(path)
    configured_exclusions = ExUnit.configuration()[:exclude]

    assert Enum.all?(TestQuarantine.filters(entries), &(&1 in configured_exclusions))
    assert TestQuarantine.filters([]) == []
  end

  defp test_module_names(files) do
    files
    |> Enum.flat_map(fn file ->
      file
      |> File.read!()
      |> then(&Regex.scan(~r/defmodule\s+([A-Z][A-Za-z0-9_.]*)\s+do/, &1, capture: :all_but_first))
      |> Enum.map(&List.first/1)
    end)
    |> MapSet.new()
  end

  test "repeated failures in two unrelated pull requests within a day qualify" do
    now = 1_800_000_000_000

    rows = [
      %{identity: "Aiur.ExampleTest :: flakes", pr: 41, run_url: "https://github.com/o/r/actions/runs/1", at_ms: now - 60_000, path: "src/test/example_test.exs", group_prs: [41]},
      %{identity: "Aiur.ExampleTest :: flakes", pr: 42, run_url: "https://github.com/o/r/actions/runs/2", at_ms: now - 30_000, path: "src/test/example_test.exs", group_prs: [42]}
    ]

    assert {:ok, [%{identity: "Aiur.ExampleTest :: flakes", observations: ^rows}]} =
             Detector.repeated(rows, now, fn _pr -> {:ok, []} end)
  end

  test "the detector ignores same-PR repeats, old failures, and tests changed by a failing PR" do
    now = 1_800_000_000_000
    old = %{identity: "Aiur.ExampleTest :: flakes", pr: 41, run_url: "run-1", at_ms: now - 90_000_000, path: "src/test/example_test.exs", group_prs: [41]}
    fresh = %{old | pr: 42, run_url: "run-2", at_ms: now - 30_000, group_prs: [42]}

    assert {:ok, []} = Detector.repeated([fresh, %{fresh | run_url: "run-3"}], now, fn _pr -> {:ok, []} end)
    assert {:ok, []} = Detector.repeated([old, fresh], now, fn _pr -> {:ok, []} end)
    assert {:ok, []} = Detector.repeated([%{fresh | pr: 41, group_prs: [41]}], now, fn _pr -> {:ok, ["src/test/example_test.exs"]} end)
    same_pr = %{fresh | run_url: "run-3"}
    same_run = %{fresh | pr: 41, group_prs: [41]}
    assert {:ok, []} = Detector.repeated([fresh, same_pr], now, fn _pr -> {:ok, []} end)
    assert {:ok, []} = Detector.repeated([fresh, same_run], now, fn _pr -> {:ok, []} end)
  end

  test "same PRs failing in both merge groups are not independent evidence" do
    now = 1_800_000_000_000

    rows = [
      %{identity: "Aiur.ExampleTest :: flakes", pr: 41, run_url: "run-1", at_ms: now - 60_000, path: "test/example_test.exs", group_prs: [41, 42]},
      %{identity: "Aiur.ExampleTest :: flakes", pr: 42, run_url: "run-1", at_ms: now - 60_000, path: "test/example_test.exs", group_prs: [41, 42]},
      %{identity: "Aiur.ExampleTest :: flakes", pr: 41, run_url: "run-2", at_ms: now - 30_000, path: "test/example_test.exs", group_prs: [41, 42]},
      %{identity: "Aiur.ExampleTest :: flakes", pr: 42, run_url: "run-2", at_ms: now - 30_000, path: "test/example_test.exs", group_prs: [41, 42]}
    ]

    assert {:ok, []} = Detector.repeated(rows, now, fn _pr -> {:ok, []} end)
  end
end
