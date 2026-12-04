defmodule Aiur.Regression.CompileTimePathsTest do
  @moduledoc """
  Guard against compile-time file-path embedding regressions (#393, #700/#702,
  #726).

  `@external_resource` and `__DIR__`-relative paths bake the build machine's
  source-tree layout into compiled BEAM files. Every time the repo layout
  moved, this class broke at a distance: #393 (`@external_resource` paths
  after the `.aiur/` consolidation), #700/#702 (stale bundled alerts path, 15
  CI failures), #726 (PromptBuilder `__DIR__` path in relocated releases).
  See docs/refactor/research-history-hotspots.md ("Layout/rename fallout").

  Every textual occurrence of `@external_resource` or `__DIR__` under
  `src/lib/` — including mentions inside docs and comments — must be on the
  explicit allowlist below. Adding a new occurrence is a deliberate act:
  confirm the path is dereferenced ONLY at compile time (content embedded via
  `File.read!/1`; nothing reads the path at runtime), then add the trimmed
  line under its file key in `@allowlist`.
  """

  use ExUnit.Case, async: true

  # src/test/aiur/regression -> src/lib
  @lib_root Path.expand("../../../lib", __DIR__)

  # File relative to src/lib => exact compile-time-only resource declarations.
  # Relative resource paths preserve invalidation when warm test builds move.
  @allowlist %{
    # The wrapper is embedded into the release at compile time and installed
    # from that embedded content; the source path is never read at runtime.
    "aiur/agent_build_guard.ex" => [
      "@script_path Path.expand(\"../../priv/build_gate_command_wrapper.bash\", __DIR__)",
      "@external_resource @script_path"
    ],
    # The guard fragments are concatenated at compile time into the two
    # installed scripts; no fragment path is read at runtime.
    "aiur/agent_github_guard/script.ex" => [
      "@root Path.expand(\"../../../priv/github_guard\", __DIR__)",
      "for {_guard, paths} <- @paths, path <- paths, do: @external_resource(path)"
    ],
    "aiur/agent_github_guard/git_script.ex" => [
      "@queue_guard_path Path.expand(\"../../../priv/github_merge_queue_push_guard.sh\", __DIR__)",
      "@external_resource @queue_guard_path"
    ],
    # Embed the worker skill names so config validation and workspace installation share the same bundle in a release.
    "aiur/config/bundled_worker_skills.ex" => [
      "@manifest Path.expand(\"../../../../.claude/skills/compound-engineering.skills\", __DIR__)",
      "@external_resource Path.relative_to(@manifest, File.cwd!(), force: true)"
    ],
    # Ticket status JSON is embedded during compilation; runtime reads the compiled map.
    "aiur/build_order/ticket_status.ex" => [
      "@taxonomy_path Path.expand(\"../../../priv/static/build-home/ticket-status.json\", __DIR__)",
      "@external_resource @taxonomy_path"
    ],
    "aiur/github/access/wrapper.ex" => [
      "@broker_root Path.expand(\"../../../../priv/github_budget\", __DIR__)",
      "for path <- @broker_paths, do: @external_resource(path)",
      "@broker_metrics_path Path.expand(\"../../../../priv/github_budget_metrics.py\", __DIR__)",
      "@external_resource @broker_metrics_path",
      "@socket_client_path Path.expand(\"../../../../priv/github_budget_socket.py\", __DIR__)",
      "@external_resource @socket_client_path"
    ],
    # The current PR-body template is embedded in the release at compile time.
    "aiur/github/publication/body.ex" => [
      "@template_path Path.expand(\"../../../../../.github/pull_request_template.md\", __DIR__)",
      "@external_resource @template_path"
    ],
    "aiur/github/access/wrapper_recursion.ex" => [
      "@snippet_path Path.expand(\"../../../../priv/guard_recursion.sh\", __DIR__)",
      "@external_resource @snippet_path"
    ],
    "aiur/github/access/wrapper_source.ex" => [
      "@root Path.expand(\"../../../../priv/github_guard\", __DIR__)",
      "@external_resource @manifest",
      "for path <- @paths, do: @external_resource(path)"
    ],
    "aiur/github/budget_broker_source.ex" => [
      "@root Path.expand(\"../../../priv\", __DIR__)",
      "for path <- @paths, do: @external_resource(path)"
    ],
    "aiur/agent_skills.ex" => [
      "The skill files are embedded at COMPILE time (via `@external_resource` +",
      "`priv/`, not the repo's `.claude` tree. (A runtime `__DIR__`-relative read",
      "@skills_root Path.expand(\"../../../\#{@bundled_skills_dir}\", __DIR__)",
      "@external_resource Path.relative_to(@compound_engineering_version_file, File.cwd!(), force: true)",
      "@external_resource Path.relative_to(@compound_engineering_manifest_file, File.cwd!(), force: true)",
      "@external_resource Path.relative_to(@compound_engineering_license_file, File.cwd!(), force: true)",
      "for path <- bundled_paths, do: @external_resource(Path.relative_to(path, File.cwd!(), force: true))"
    ],
    "aiur/init/executor_reminder.ex" => [
      "@fragment_path Path.expand(\"../../../../packaging/npm/aiur-cli/share/executor-reminder.json\", __DIR__)",
      "@external_resource Path.relative_to(@fragment_path, File.cwd!(), force: true)"
    ],
    "aiur/init/templates.ex" => [
      "@prompt_example_path Path.expand(\"../../../../.aiur/examples/prompt.md.example\", __DIR__)",
      "@external_resource Path.relative_to(@prompt_example_path, File.cwd!(), force: true)",
      "@example_path Path.expand(\"../../../../.aiur/examples/config.example\", __DIR__)",
      "@external_resource Path.relative_to(@example_path, File.cwd!(), force: true)",
      "@aiurhooks_example_path Path.expand(\"../../../../.aiur/examples/hooks.example\", __DIR__)",
      "@external_resource Path.relative_to(@aiurhooks_example_path, File.cwd!(), force: true)",
      "@alerts_macos_example_path Path.expand(\"../../../../.aiur/examples/alerts.macos.example\", __DIR__)",
      "@alerts_linux_example_path Path.expand(\"../../../../.aiur/examples/alerts.linux.example\", __DIR__)",
      "@external_resource Path.relative_to(@alerts_macos_example_path, File.cwd!(), force: true)",
      "@external_resource Path.relative_to(@alerts_linux_example_path, File.cwd!(), force: true)",
      "@executor_handoff_example_path Path.expand(\"../../../../.aiur/examples/executor-handoff.md.example\", __DIR__)",
      "@external_resource Path.relative_to(@executor_handoff_example_path, File.cwd!(), force: true)"
    ],
    # Glossary bytes are embedded at compilation; runtime never reads the skill path.
    "aiur/voice_converse/host/roles.ex" => [
      "@glossary_path Path.expand(\"../../../../../.claude/skills/aiur-agent/dictated-input.md\", __DIR__)",
      "@external_resource @glossary_path"
    ],
    # The TypeScript-generated policy is embedded as a map. Runtime delivery never reads the path.
    "aiur/orchestrator/ticket_input.ex" => [
      ~S|@policy_path Path.expand("../../../priv/ticket_input_policy.json", __DIR__)|,
      "@external_resource Path.relative_to(@policy_path, File.cwd!(), force: true)"
    ],
    # Intake uses the generated TypeScript policy at compilation only.
    "aiur/github/ticket_intake.ex" => [
      ~S|@policy_path Path.expand("../../../priv/ticket_intake_policy.json", __DIR__)|,
      "@external_resource Path.relative_to(@policy_path, File.cwd!(), force: true)"
    ],
    "aiur/overlap_reviewer/matcher.ex" => [
      ~S|@intake_policy Path.expand("../../../priv/ticket_intake_policy.json", __DIR__)|,
      "@external_resource Path.relative_to(@intake_policy, File.cwd!(), force: true)"
    ],
    "aiur/prompt_builder.ex" => [
      "@shared_prompt_path Path.expand(\"../../prompts/shared-agent-instructions.md\", __DIR__)",
      "@external_resource @shared_prompt_path",
      "@daemon_prompt_path Path.expand(\"../../prompts/shared-agent-instructions-daemon.md\", __DIR__)",
      "@external_resource @daemon_prompt_path"
    ],
    "aiur_web/static_assets.ex" => [
      "@dashboard_css_glob Path.relative_to(Path.expand(\"../../priv/static/css/*.css\", __DIR__), File.cwd!(), force: true)",
      "for part <- @dashboard_css_parts, do: @external_resource(part)",
      "@dashboard_fonts_path Path.expand(\"../../priv/static/aiur-style/fonts.css\", __DIR__)",
      "@dashboard_palette_path Path.expand(\"../../priv/static/dashboard-palette.css\", __DIR__)",
      "@external_resource Path.relative_to(@dashboard_fonts_path, File.cwd!(), force: true)",
      "@external_resource Path.relative_to(@dashboard_palette_path, File.cwd!(), force: true)",
      "@dom_svg_layout_adapter_path Path.expand(\"../../priv/static/aiur-dom-svg-layout-adapter.js\", __DIR__)",
      "@external_resource Path.relative_to(@dom_svg_layout_adapter_path, File.cwd!(), force: true)",
      "@external_resource @phoenix_html_js_path",
      "@external_resource @phoenix_js_path",
      "@external_resource @phoenix_live_view_js_path"
    ],
    # Provider mark bytes are embedded in the module; rendering never reads the paths.
    "aiur_web/streamdeck/render/marks.ex" => [
      ~S|path = Path.expand("../../../../priv/static/#{file}", __DIR__)|,
      "@external_resource Path.relative_to(path, File.cwd!(), force: true)"
    ],
    # Heroicon SVG bodies are embedded during compilation; runtime rendering
    # reads the compiled map and never dereferences these source paths.
    "aiur/heroicons.ex" => [
      "@external_resource path"
    ],
    # These schema files use compile-time resources only to invalidate structs
    # whose nested embed defaults are copied into their parents.
    "aiur/config/schema.ex" => [
      "@nested_schema_sources Path.wildcard(Path.join(__DIR__, \"schema/*.ex\"))",
      "do: @external_resource(Path.relative_to(source, File.cwd!(), force: true))"
    ],
    "aiur/config/schema/agent.ex" => [
      "do: @external_resource(Path.relative_to(Path.join(__DIR__, source), File.cwd!(), force: true))"
    ],
    "aiur/config/schema/build_order.ex" => [
      "@external_resource Path.relative_to(Path.join(__DIR__, \"lane.ex\"), File.cwd!(), force: true)"
    ],
    "aiur/config/schema/decisions.ex" => [
      "@external_resource Path.relative_to(Path.join(__DIR__, \"decisions_escalation.ex\"), File.cwd!(), force: true)",
      "@external_resource Path.relative_to(Path.join(__DIR__, \"decisions_native_capture.ex\"), File.cwd!(), force: true)"
    ],
    "aiur/config/schema/events.ex" => [
      "@external_resource Path.relative_to(Path.join(__DIR__, \"events_export.ex\"), File.cwd!(), force: true)"
    ],
    "aiur/config/schema/experiments.ex" => [
      "@external_resource Path.relative_to(Path.join(__DIR__, \"experiments_analyst.ex\"), File.cwd!(), force: true)",
      "@external_resource Path.relative_to(Path.join(__DIR__, \"experiments_auto.ex\"), File.cwd!(), force: true)"
    ],
    "aiur/config/schema/tracker.ex" => [
      "@external_resource Path.relative_to(Path.join(__DIR__, \"github_app.ex\"), File.cwd!(), force: true)",
      "@external_resource Path.relative_to(Path.join(__DIR__, \"github_credential.ex\"), File.cwd!(), force: true)"
    ],
    "aiur/config/schema/voice.ex" => [
      "for source <- Path.wildcard(Path.join(__DIR__, \"voice_conversation*.ex\")),",
      "do: @external_resource(Path.relative_to(source, File.cwd!(), force: true))"
    ],
    "aiur/config/schema/voice_conversation.ex" => [
      "@external_resource Path.relative_to(Path.join(__DIR__, \"voice_conversation_providers.ex\"), File.cwd!(), force: true)"
    ],
    "aiur/config/schema/voice_conversation_providers.ex" => [
      "do: @external_resource(Path.relative_to(Path.join(__DIR__, source), File.cwd!(), force: true))"
    ]
  }

  test "every @external_resource / __DIR__ usage under src/lib is allowlisted" do
    offenders =
      for {file, line_number, trimmed} <- scan_hits(),
          trimmed not in Map.get(@allowlist, file, []) do
        "#{file}:#{line_number}: #{trimmed}"
      end

    assert offenders == [], """
    Compile-time file-path embedding under src/lib not on the allowlist:

    #{Enum.join(offenders, "\n")}

    @external_resource and __DIR__-relative paths bake the build machine's
    source layout into compiled BEAM files; they silently break when the repo
    layout moves or a release is relocated. This exact class produced #393,
    #700/#702 and #726 — see docs/refactor/research-history-hotspots.md
    ("Layout/rename fallout"). Prefer runtime resolution (pattern:
    alerts_path/0 + default_alerts_path/0 in lib/aiur/alerts.ex). If the
    usage is genuinely compile-time-only (content embedded via File.read!/1
    at compile time; the path is never read at runtime), add the trimmed line
    under its file key in @allowlist in
    src/test/aiur/regression/compile_time_paths_test.exs.
    """
  end

  test "the scan walks the real source tree (vacuous-pass guard)" do
    files = Path.wildcard(Path.join(@lib_root, "**/*.ex"))

    assert length(files) >= 100,
           "expected >= 100 .ex files under #{@lib_root}, found #{length(files)} — " <>
             "the scan root is wrong and the allowlist test above passes vacuously"

    refute scan_hits() == [],
           "the scan found zero @external_resource/__DIR__ hits under src/lib — " <>
             "either the matcher broke (fix it) or the last legitimate site was " <>
             "removed (then delete this canary assertion together with @allowlist)"
  end

  # Every {file-relative-to-src/lib, 1-based line number, trimmed line} whose
  # raw line contains @external_resource or __DIR__.
  defp scan_hits do
    @lib_root
    |> Path.join("**/*.ex")
    |> Path.wildcard()
    |> Enum.flat_map(fn path ->
      relative = Path.relative_to(path, @lib_root)

      path
      |> read_source!()
      |> String.split("\n")
      |> Enum.with_index(1)
      |> Enum.filter(fn {line, _number} ->
        String.contains?(line, "@external_resource") or String.contains?(line, "__DIR__")
      end)
      |> Enum.map(fn {line, number} -> {relative, number, String.trim(line)} end)
    end)
  end

  # `File.read!/1` queues on the VM-wide file server, which async source scans
  # saturate in CI; `:prim_file` reads in the calling process instead.
  defp read_source!(path) do
    {:ok, source} = :prim_file.read_file(path)
    source
  end
end
