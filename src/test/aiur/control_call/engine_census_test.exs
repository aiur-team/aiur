defmodule Aiur.ControlCall.EngineCensusTest do
  use ExUnit.Case, async: false

  import Aiur.TestSupport.EngineCase

  alias Aiur.ControlCall
  alias Aiur.ControlCall.Allowlist
  Code.require_file("../../support/executor_session_rpc_assertions.ex", __DIR__)

  @wrapper_cases [
    {"status", "cmd_status", :read, []},
    {"status handoff", "cmd_status --handoff --json", :read, []},
    {"executor session", "cmd_executor_session --json", :read, []},
    {"usage", "cmd_usage", :read, []},
    {"usage Codex refresh", "cmd_usage codex --refresh", :write, []},
    {"agents", "cmd_agents", :read, []},
    {"agents all", "cmd_agents --all", :read, []},
    {"agents json", "cmd_agents --json", :read, []},
    {"config explain", "cmd_config explain agent.priority --project o/a --json", :read, []},
    {"pause global", "cmd_pause_resume pause", :write, []},
    {"resume all", "cmd_pause_resume resume --all", :write, []},
    {"resume tickets", "cmd_pause_resume resume 123 456", :write, []},
    {"redispatch", "cmd_redispatch 123 --backend codex", :write, []},
    {"ownership take", "cmd_executor_ownership take 123", :write, []},
    {"ownership release", "cmd_executor_ownership release 123", :write, []},
    {"reset budget", "cmd_reset_budget 123 456", :write, []},
    {"todo", "run_todo --todo 123 456", :write, []},
    {"workspace recover", "cmd_workspace_recover ENG-123 7", :write, []},
    {"listen mode read", "cmd_listen_mode 123 --json", :read, []},
    {"listen mode write", "cmd_listen_mode 123 async --expected-version 0", :write, []},
    {"message", "cmd_message 123 hello from operator", :write, []},
    {"notify", "cmd_notify review_ready PR is green --ticket 645 --url https://example.test/pr/1", :write, []},
    {"executor say", "cmd_executor_say hello [\"/tmp/capture.png\"]", :write, []},
    {"message with idempotency key", "cmd_message 123 --message-id msg-1 hello", :write, []},
    {"message status", "cmd_message --status 7", :read, []},
    {"set max agents", "cmd_set max-agents 5", :write, []},
    {"set runtime setting", "cmd_set agent.max_concurrent_builds 2", :write, []},
    {"unset runtime setting", "cmd_set --unset agent.max_concurrent_builds", :write, []},
    {"list runtime settings", "cmd_set --list", :read, []},
    {"list runtime settings as JSON", "cmd_set --list --json", :read, []},
    {"epic list", "cmd_epic list --json", :read, []},
    {"epic set", "cmd_epic set lane 123 --as operator", :write, []},
    {"queue show", "cmd_queue show --json", :read, []},
    {"queue order display", "cmd_queue order", :read, []},
    {"units", "cmd_units --scope all --condition active --format records --json", :read, []},
    {"build orders", "cmd_build_orders 123 --json", :read, []},
    {"build orders published contract", "cmd_build_orders 123 --json --contract build-order.v1", :read, []},
    {"analytics", "cmd_analytics --range full --since 2026-01-01 --build-order 123 --json", :read, []},
    {"GitHub cost", "usage_alias github-cost --json", :read, []},
    {"GitHub usage", "usage_alias github-usage --json", :read, []},
    {"capabilities", "cmd_capabilities --json", :read, []},
    {"commands", "cmd_commands --filter all --blocking --ticket 123 --search x --cursor next --limit 1 --json", :read, []},
    {"alerts", "cmd_alerts --needs-attention --limit 1", :read, []},
    {"executor sweep read", "cmd_executor_sweep --json", :read, []},
    {"executor sweep apply", "cmd_executor_sweep --apply", :write, []},
    {"ownership migrate dry run", "cmd_ownership migrate --map a=b --json", :read, []},
    {"ownership migrate apply", "cmd_ownership migrate --map a=b --apply", :write, []},
    {"watch full", "cmd_watch --full", :read, []},
    {"watch changes", "cmd_watch --changes", :write, []},
    {"ticket estimate", "cmd_ticket estimate 123 0.5 --reason test --by operator --json", :write, []},
    {"ticket usage", "usage_alias ticket-usage 123 --json", :read, []},
    {"experiments list", "cmd_experiments list", :read, []},
    {"experiments stats", "cmd_experiments stats 123", :read, []},
    {"experiments freeze", "cmd_experiments freeze", :write, []},
    {"experiments amend", "cmd_experiments amend baseline --change-at 2026-12-16T18:00:00Z", :write, []},
    {"operator relay answer", "cmd_operator_relay_answer decision --expected-version 1 --option yes --quote approved --relayed-by executor --idempotency-key key", :write, []},
    {"executor ack", "cmd_executor_ack dec_0123456789abcdef --executor-id worker", :write, []},
    {"executor answer", "cmd_executor_answer decision --expected-version 1 --option yes --rationale approved --idempotency-key key", :write, []},
    {"executor escalate", "cmd_executor_escalate decision --expected-version 1 --reason help", :write, []},
    {"executor reclassify", "cmd_executor_reclassify decision --expected-version 1 --rationale update", :write, []},
    {"executor moot", "cmd_executor_moot decision --expected-version 1 --reason-class obsolete", :write, []},
    {"executor wait with session env", "cmd_executor_wait --timeout 2 --as worker", :write, Aiur.TestSupport.ExecutorSessionRPCAssertions.env()},
    {"executor wait deferred acknowledgement", "cmd_executor_wait --defer-ack --ack-through 44 --json --as worker", :write, Aiur.TestSupport.ExecutorSessionRPCAssertions.env()},
    {"executor roster", "cmd_executor_roster --json", :read, []},
    {"executor fast forward", "cmd_executor_fast_forward 44 --as worker", :write, []},
    {"executor claim", "cmd_executor_claim --as worker", :write, []},
    {"executor release", "cmd_executor_release --as worker", :write, []},
    {"executor revoke", "cmd_executor_revoke worker", :write, []},
    {"executor emit", "cmd_executor_emit ticket.5965.agent.test --payload '{}'", :write, []},
    {"executor subscribe", "cmd_executor_subscription executor-subscribe ticket.5965.agent.#", :write, []},
    {"executor unsubscribe", "cmd_executor_subscription executor-unsubscribe ticket.5965.agent.#", :write, []},
    {"executor subscriptions", "cmd_executor_subscriptions", :read, []},
    {"listen validation", "cmd_listen --ticket 123", :read, []},
    {"pause all", "cmd_pause_resume pause --all", :write, []}
  ]

  @local_cases %{
    "queue" => [
      {"show --json", :read},
      {"order", :read},
      {"add 123 456 --queue team --rank 0", :tickets},
      {"set team --start-on default", :tickets},
      {"remove 123", :tickets},
      {"reorder 123 --to 0", :tickets},
      {"order team --to 0", :tickets},
      {"hold 123", :tickets},
      {"release 123", :tickets},
      {"recover", :tickets},
      {"clear --remove-markers --yes", :tickets}
    ],
    "epic" => [
      {"create demo --label Demo --root 123", :tickets},
      {"edit demo --label Renamed", :tickets},
      {"add demo child", :tickets},
      {"remove demo child", :tickets},
      {"show demo --json", :read},
      {"list --json", :read},
      {"set lane 123 --as operator", :tickets},
      {"clear 123", :tickets},
      {"confirm 123 --lane lane", :tickets}
    ],
    "feature" => [
      {"create demo --label Demo --lane lane=Lane --lane-icon lane=command-line", :tickets},
      {"add demo 123 --lane lane --move", :tickets},
      {"remove demo 123", :tickets},
      {"also demo 123 --remove", :tickets},
      {"baseline demo --replace", :tickets},
      {"edit demo --label Demo --add-lane lane=Lane", :tickets},
      {"confirm demo 123", :tickets},
      {"show demo --json", :read}
    ]
  }
  @guarded_wrappers %{
    "cmd_queue" => ~s|Aiur.AgentControlCLI.queue(verb: :add, caller_agent_workspace: "")|,
    "cmd_operator_answer" => ~s|Aiur.AgentControlCLI.operator_answer(decision_id: "d", operator: true, option_id: "o", expected_version: 1, confirmation: "d")|,
    "cmd_alerts" => ~s|Aiur.AgentControlCLI.alerts(argv: ["ack", "ticket.1.agent.attention.test", "--executor-id", "operator"])|,
    "run_account_login" => ~s|System.cmd("codex", [])|,
    "run_claude_login" => ~s|System.cmd("claude", [])|
  }

  test "every public AgentControlCLI function has an explicit classification" do
    entries = Allowlist.entries()
    missing = Enum.reject(Aiur.AgentControlCLI.__info__(:functions), &Map.has_key?(entries, {[:Aiur, :AgentControlCLI], elem(&1, 0), elem(&1, 1)}))
    assert missing == [], "unclassified public AgentControlCLI functions: #{inspect(missing)}"
  end

  test "the client fan-out read fixture stays inside the server read allowlist" do
    path = Path.expand("../../../../packaging/npm/aiur-cli/test/fixtures/control-read-commands.json", __DIR__)
    fixture = path |> File.read!() |> Jason.decode!()

    assert fixture["version"] == 1

    for %{"argv" => argv, "expression" => expression} <- fixture["commands"] do
      assert {:ok, %{scope: :read}} = ControlCall.parse(expression, remote: true, max_scope: :read),
             "#{Enum.join(argv, " ")} is not a server-approved read: #{expression}"
    end
  end

  test "the fleet executor wait fixture is accepted by the remote control parser" do
    path = Path.expand("../../../../packaging/npm/aiur-cli/test/fixtures/control-read-commands.json", __DIR__)
    fixture = path |> File.read!() |> Jason.decode!()
    command = hd(fixture["remote_write_commands"])

    assert {:ok, %{scope: :write}} = ControlCall.parse(command["expression"], remote: true)
  end

  test "real engine wrappers emit allowlisted expressions with their expected scope" do
    for {name, command, expected_scope, env} <- @wrapper_cases do
      expression = capture_rpc(command, env)

      result = ControlCall.parse(expression)

      assert {:ok, %{scope: ^expected_scope}} = result,
             "#{name} emitted #{expression}, parsed as #{inspect(result)}"
    end
  end

  for {command, cases} <- @local_cases do
    test "every local #{command} verb has its expected allowlist scope and category" do
      command = unquote(command)
      cases = unquote(Macro.escape(cases))
      tested_verbs = MapSet.new(cases, fn {args, _} -> hd(String.split(args)) end)
      assert engine_verbs(command) == tested_verbs, "update the local #{command} fixtures when its case arms change"

      for {args, category} <- cases do
        scope = Map.fetch!(%{read: :read, tickets: :write}, category)
        expression = capture_rpc("cmd_#{command} #{args}", [{"AIUR_PROJECT", "sample/repo"}])
        result = ControlCall.parse(expression, remote: false)

        assert match?({:ok, %{scope: ^scope, category: ^category, project: {"sample/repo", nil}, remote: false}}, result),
               "#{command} #{args} emitted #{inspect(expression)}, parsed as #{inspect(result)}"
      end
    end
  end

  test "real guarded queue verbs are classified as local-only" do
    source = File.read!(Path.expand("../../../../packaging/npm/aiur-cli/libexec/aiur-queue.sh", __DIR__))
    assert source =~ "queue_workspace_guard"

    for {arguments, :tickets} <- @local_cases["queue"] do
      expression = capture_rpc("cmd_queue #{arguments}")
      result = ControlCall.parse(expression, remote: true)
      assert result == {:error, :denied_remote}, "queue #{arguments}: #{expression} parsed as #{inspect(result)}"
    end
  end

  test "every wrapper with an operator, TTY or agent-session guard is local-only" do
    scripts = Path.wildcard(Path.expand("../../../../packaging/npm/aiur-cli/libexec/**/*.sh", __DIR__))
    guarded = Enum.flat_map(scripts, &guarded_wrapper_names/1) |> Enum.uniq() |> Enum.sort()
    expected = Map.keys(@guarded_wrappers) |> Enum.sort()

    assert guarded == expected,
           "guarded engine wrappers changed: expected #{inspect(expected)}, found #{inspect(guarded)}"

    for {wrapper, expression} <- @guarded_wrappers do
      assert {:error, reason} = ControlCall.parse(expression),
             "#{wrapper} has a local-only guard but its RPC was accepted"

      assert reason in [:denied_remote, :not_allowlisted],
             "#{wrapper} has a local-only guard but parsed as #{inspect(reason)}"
    end
  end

  test "TTY-gated operator answers remain local-only" do
    source = File.read!(Path.expand("../../../../packaging/npm/aiur-cli/libexec/engine/executor_commands.sh", __DIR__))
    assert source =~ "cmd_operator_answer()"
    assert source =~ "[ ! -t 0 ] || [ ! -t 1 ]"

    assert {:error, :denied_remote} =
             ControlCall.parse(~s|Aiur.AgentControlCLI.operator_answer_preview(decision_id: "d", operator: true, option_id: "o", expected_version: 1, confirmation: "d")|)

    assert {:error, :denied_remote} =
             ControlCall.parse(~s|Aiur.AgentControlCLI.operator_answer(decision_id: "d", operator: true, option_id: "o", expected_version: 1, confirmation: "d")|)
  end

  test "agent-only alert acknowledgements remain local-only" do
    source = File.read!(Path.expand("../../../../packaging/npm/aiur-cli/libexec/engine/report_commands.sh", __DIR__))
    assert source =~ "alerts ack is operator-only"

    assert {:error, :denied_remote} =
             ControlCall.parse(~s|Aiur.AgentControlCLI.alerts(argv: ["ack", "ticket.1.agent.attention.duplicate-dispatch", "--executor-id", "operator"])|)
  end

  test "runtime-built and non-call expressions have explicit outcomes" do
    for {expression, expected_scope} <- [
          {"Aiur.AgentControlCLI.executor_wait(timeout_ms: 300000, json: false, as: \"worker\", env: [{\"CLAUDE_CODE_SESSION_ID\", \"s-1\"}, {\"PWD\", \"/repo\"}])", :write},
          {"Aiur.AgentControlCLI.executor_fast_forward(44, [as: \"worker\"])", :write},
          {"Aiur.AgentControlCLI.executor_claim([as: \"worker\"])", :write},
          {"Aiur.AgentControlCLI.executor_release([as: \"worker\"])", :write},
          {"Aiur.AgentControlCLI.executor_revoke(\"worker\")", :write},
          {"Aiur.AgentControlCLI.executor_emit(Base.decode64!(\"dGlja2V0LjU5NjUuYWdlbnQudGVzdA==\"), Base.decode64!(\"e30=\"))", :write},
          {"Aiur.AgentControlCLI.executor_subscribe(Base.decode64!(\"dGlja2V0LjU5NjUuYWdlbnQuIw==\"))", :write},
          {"Aiur.AgentControlCLI.executor_unsubscribe(Base.decode64!(\"dGlja2V0LjU5NjUuIw==\"))", :write},
          {"Aiur.AgentControlCLI.analytics([range: :run])", :read},
          {"Aiur.Usage.CLI.rpc(\"codex\", true)", :read},
          {"Aiur.AgentControlCLI.message(\"123\", Base.decode64!(\"aGVsbG8=\"), \"msg-1\")", :write},
          {"Aiur.AgentControlCLI.todo([\"123\"], [only: true, budget_ms: 1000, emit_exit_marker: true])", :write},
          {"Aiur.AgentControlCLI.pause(:all)", :write},
          {"Aiur.AgentControlCLI.take([\"123\"], \"operator\")", :write},
          {"Aiur.AgentControlCLI.recover_workspace(Base.decode64!(\"RU5HLTEyMw==\"), 7)", :write},
          {"Aiur.AgentControlCLI.set_max_agents(2)", :write},
          {"Aiur.AgentControlCLI.usage(:codex)", :deny},
          {"Aiur.AgentControlCLI.executor_listen(topic: \"executor.#\")", :deny},
          {"Aiur.AgentControlCLI.prepare_handoff([])", :deny},
          {"Aiur.Handoff.CLI.prepare()", :deny},
          {"Aiur.PrMerge.Record.publish(\"{}\")", :deny}
        ] do
      case {ControlCall.parse(expression), expected_scope} do
        {{:ok, %{scope: scope}}, scope} when scope in [:read, :write] -> :ok
        {{:error, :denied_remote}, :deny} -> :ok
        {result, scope} -> flunk("runtime census expected #{scope} for #{expression}, got #{inspect(result)}")
      end
    end
  end

  defp capture_rpc(command, env \\ []) do
    script = """
    cd /
    run_control_rpc() { printf '%s\\n' "$1"; }
    run_control_stream() { return 0; }
    #{command}
    """

    {output, 0} =
      run_sourced_engine(script, [
        {"USER", "operator"},
        {"AIUR_AGENT_WORKSPACE", nil},
        {"AIUR_PROJECT_ROOT", nil},
        {"AIUR_REPO_ROOT", nil} | env
      ])

    output |> String.split("\n", trim: true) |> Enum.find(&String.starts_with?(&1, "Aiur."))
  end

  defp engine_verbs(command) do
    source = File.read!(Path.expand("../../../../packaging/npm/aiur-cli/libexec/aiur-#{command}.sh", __DIR__))
    # The first case in each wrapper dispatches on the verb. Later cases parse flags.
    [_, arms] = Regex.run(~r/^\h+case [^\n]+ in\n(.*?)^\h+esac\b/ms, source)

    ~r/^\h+([\w-]+(?:\h*\|\h*[\w-]+)*)\)/m
    |> Regex.scan(arms, capture: :all_but_first)
    |> List.flatten()
    |> Enum.flat_map(&String.split(&1, ~r/\h*\|\h*/))
    |> MapSet.new()
  end

  defp guarded_wrapper_names(path) do
    source = File.read!(path)
    functions = shell_functions(source)

    direct =
      functions
      |> Enum.filter(fn {_name, body} ->
        body =~ ~r/\[\s*!\s*-t\s+[01]\s*\]/ or
          body =~ ~r/env\s*\|\s*grep\s+-E\s+'\^\(AIUR_AGENT_/ or
          (body =~ "AIUR_AGENT_WORKSPACE" and body =~ "blocked inside agent workspaces" and body =~ "exit 64") or
          body =~ "alerts ack is operator-only"
      end)
      |> Enum.map(&elem(&1, 0))

    direct
    |> Enum.map(fn
      "queue_workspace_guard" -> "cmd_queue"
      "cmd_alerts" -> "cmd_alerts"
      "cmd_operator_answer" -> "cmd_operator_answer"
      name -> name
    end)
  end

  defp shell_functions(source) do
    declarations = Regex.scan(~r/(?m)^([A-Za-z_][A-Za-z0-9_]*)\(\)\s*\{/, source, return: :index)
    offsets = Enum.map(declarations, fn [{start, _}, {name_start, name_len}] -> {start, binary_part(source, name_start, name_len)} end)

    offsets
    |> Enum.with_index()
    |> Enum.map(fn {{start, name}, index} ->
      finish =
        case Enum.at(offsets, index + 1) do
          {next, _} -> next
          nil -> byte_size(source)
        end

      {name, binary_part(source, start, finish - start)}
    end)
  end
end
