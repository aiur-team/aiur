defmodule Aiur.BaseBranchLiteralGuardTest do
  use ExUnit.Case, async: true

  @allowed_main_literals %{
    # LiveView's root marker is a framework selector, not a branch default.
    "aiur_web/components/layouts.ex" => [~s|document.querySelector("[data-phx-main]")|],
    "aiur_web/live/streamdeck_live.ex" => [~s(class="sd-key-main")],
    # Policy labels are identifiers, independent of the configured integration branch.
    "aiur/config/schema/merge_policy.ex" => [~s|field(:fixer_label, :string, default: "main-fix")|, ~s|field(:full_ci_labels, {:array, :string}, default: ["main-fix"])|],
    # MP4 event topics, status fields and component log names are fixed identifiers,
    # independent of Config.base_branch(); subscriptions and polling use that configured branch.
    "aiur/executor_bindings.ex" => [
      ~S|{"system.main.ci.failed", "ci:auto"},|,
      ~S|{"system.main.ci.failed.resolved", "ci:auto"},|,
      ~S|{"system.main.ci.flaked", "ci:auto"},|,
      ~S|{"system.main.ci.flake_rerun", "ci:auto"},|,
      ~S|{"system.main.ci.canary", "attention:auto"},|,
      ~S|{"system.main.ci.unavailable", "attention:auto"},|,
      ~S|{"system.main.fixer.*", "attention:auto"},|
    ],
    # Catalog rows describe these same fixed producer topics; they are not branch defaults.
    "aiur/events/catalog/github_system_entries.ex" => [
      ~S|{"system.main.ci.canary", "github-listeners"}|,
      ~S|{"system.main.ci.failed", "github-listeners"}|,
      ~S|{"system.main.ci.flake_rerun", "github-listeners"}|,
      ~S|{"system.main.ci.flaked", "github-listeners"}|,
      ~S|{"system.main.ci.repo_wide_failure.*", "github-listeners"}|,
      ~S|{"system.main.ci.unavailable", "github-listeners"}|,
      ~S|{"system.main.fixer.dispatch_unavailable", "github-listeners"}|,
      ~S|{"system.main.fixer.failed", "github-listeners"}|,
      ~S|{"system.main.fixer.held", "github-listeners"}|,
      ~S|{"system.main.fixer.needs_triage", "github-listeners"}|,
      ~S|{"system.main.fixer.no_pr", "github-listeners"}|,
      ~S|{"system.main.fixer.stalled", "github-listeners"}|
    ],
    "aiur/events/catalog/system_entries.ex" => [~S|{"system.main.ci.failed.resolved", "orchestration"}|],
    "aiur/main_watch.ex" => [
      ~S|Logger.warning("main-watch poll failed: #{inspect(reason)}")|,
      ~S|if Enum.any?(events, &(elem(&1, 0) == "system.main.ci.flaked")) do|,
      ~S|[{"system.main.ci.flake_rerun", %{sha: observation.sha, signature: observation.digest.signature, outcome: outcome, run_urls: observation.run_urls}}]|,
      ~S|Logger.warning("main-watch reconcile unavailable: #{inspect(reason)}")|,
      ~S|event = {"system.main.ci.unavailable", %{reason: inspect(reason), unavailable_since_ms: since}}|,
      ~S|event = {"system.main.ci.canary", payload}|,
      ~S|Logger.warning("main-watch persistence failed: #{inspect(reason)}")|,
      ~S|defp attention?("system.main.ci.flake_rerun", %{outcome: outcome}) when is_list(outcome), do: Enum.any?(outcome, &(&1.result.status != "ok"))|,
      ~S|defp attention?(topic, _payload), do: topic in ["system.main.ci.failed", "system.main.ci.canary", "system.main.ci.unavailable", "system.main.ci.flake_rerun"]|,
      ~S|do: topic in ["system.main.ci.failed", "system.main.ci.canary", "system.main.ci.unavailable", "system.main.ci.flake_rerun", "system.release.failed"]|
    ],
    "aiur/main_watch/state.ex" => [
      ~S|events = if state.status == :red, do: [{"system.main.ci.failed.resolved", recovery}], else: []|,
      ~S|topic = if flaked, do: "system.main.ci.flaked", else: "system.main.ci.failed"|
    ],
    # This recovery protocol's event topic and PR comment are fixed identifiers.
    "aiur/landing_watch.ex" => [~S|"system.main.ci.failed.resolved"|],
    "aiur/landing_watch/pr_rerun.ex" => [~S|"main CI recovered"|],
    "aiur/events/github_ci_poller/repo_wide_failure.ex" => [
      ~S|"system.main.ci.repo_wide_failure.#{suffix}"|,
      ~S|"Required PR checks match the latest failing main run; affected PRs remain in CI wait until main is green."|
    ],
    # Fixer topics and evidence markers are protocol identifiers, independent of the base branch.
    "aiur/main_watch/fixer.ex" => [
      ~S|"system.main.fixer.failed"|,
      ~S|"system.main.fixer.needs_triage"|,
      ~S|"system.main.fixer.dispatch_unavailable"|,
      ~S|"system.main.fixer.no_pr"|,
      ~S|"<!-- aiur:main-watch test="|,
      ~S|"<!-- aiur:main-watch test=#{hash(identity)} -->"|
    ],
    "aiur/main_watch/fixer_watchdog.ex" => [~S|"system.main.fixer.stalled"|],
    "aiur/github/main_fixer.ex" => [
      ~S|@marker ~r/<!-- aiur:main-watch signature=([a-f0-9]{64}) sha=([a-f0-9]{40}) -->/|
    ],
    "aiur/merge_policy_cli.ex" => [
      ~S|"MERGE POLICY ci=#{policy.ci} local_tests=#{policy.local_tests}#{labels(policy)} role=#{role} repo_global_off=#{disabled(role)} main_watch=#{watch(policy, role)} watcher=#{state.watcher}#{watch_error(state)} landing_watcher=#{landing.watcher}#{main(policy, state)}"|,
      ~S|defp labels(%{ci: "wait", full_ci_labels: ["main-fix"]}), do: ""|,
      ~S|"main=unavailable last_known=" <>|,
      ~S|String.replace_prefix(main_state(Map.delete(state, :unavailable), now_ms), "main=", "") <>|,
      ~S|"main=unavailable last_known=" <> String.replace_prefix(main_state(Map.delete(state, :unavailable), now_ms), "main=", "") <> runner_starvation(state)|,
      ~S|"main=red" <> observation(state, now_ms) <> since <> fixer|,
      ~S|def main_state(%{status: :green} = state, now_ms), do: "main=green" <> event_source(state) <> observation(state, now_ms)|,
      ~S|def main_state(%{status: :green} = state, now_ms), do: "main=green" <> observation(state, now_ms)|,
      ~S|def main_state(_state, _now_ms), do: "main=unknown"|
    ]
  }

  test "production code contains no hardcoded main branch literal" do
    lib_root = Path.expand("../../lib", __DIR__)

    violations =
      lib_root
      |> Path.join("**/*.{ex,exs}")
      |> Path.wildcard()
      |> Enum.flat_map(fn path ->
        relative_path = Path.relative_to(path, lib_root)
        source = read_source!(path)
        lines = String.split(source, "\n")

        source
        |> hardcoded_main_literal_lines()
        |> Enum.reject(fn line_number -> allowed_main_literal?(relative_path, Enum.at(lines, line_number - 1)) end)
        |> Enum.map(fn line_number -> "#{relative_path}:#{line_number}" end)
      end)

    assert violations == [],
           "hardcoded base-branch literal found; route the value through Aiur.Config.base_branch instead:\n" <>
             Enum.join(violations, "\n")
  end

  test "guard catches every quoted main token while allowing function names" do
    assert hardcoded_main_literal_lines("defp base_branch do\n  _ -> \"main\"\nend") == [2]
    assert hardcoded_main_literal_lines("def prewarm_label, do: \"fetching main\"") == [1]
    assert hardcoded_main_literal_lines("def main(args), do: args\nmode = \"main\"") == [2]
    assert hardcoded_main_literal_lines("def main(args), do: args") == []
  end

  defp hardcoded_main_literal_lines(source) do
    source
    |> String.split("\n")
    |> Enum.with_index(1)
    |> Enum.filter(fn {line, _line_number} -> String.match?(line, ~r/"[^"\n]*\bmain\b[^"\n]*"/i) end)
    |> Enum.map(&elem(&1, 1))
  end

  defp allowed_main_literal?(path, line) do
    Enum.any?(Map.get(@allowed_main_literals, path, []), &String.contains?(line, &1))
  end

  # `File.read!/1` queues on the VM-wide file server, which async source scans
  # saturate in CI; `:prim_file` reads in the calling process instead.
  defp read_source!(path) do
    {:ok, source} = :prim_file.read_file(path)
    source
  end
end
