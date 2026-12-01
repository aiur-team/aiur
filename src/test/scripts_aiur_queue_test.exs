defmodule Aiur.ScriptsQueueTest do
  use ExUnit.Case, async: true
  @handler Path.expand("../../packaging/npm/aiur-cli/libexec/aiur-queue.sh", __DIR__)

  test "mutations refuse caller workspace and workspace paths before RPC" do
    for verb <- ["add", "remove", "reorder", "hold", "release"] do
      assert {output, 64} = command([verb, "1"], [{"AIUR_AGENT_WORKSPACE", "/caller"}])
      assert output =~ "aiur queue changes are blocked inside agent workspaces"
      refute output =~ "RPC:"
    end

    for variable <- ["PWD", "AIUR_PROJECT_ROOT", "AIUR_REPO_ROOT"] do
      assert {output, 64} = command(["add", "1"], [{if(variable == "PWD", do: "TEST_QUEUE_PWD", else: variable), "/host/aiur-workspaces/repo/1"}])
      refute output =~ "RPC:"
    end
  end

  # Existing read behavior is a deliberate future-regression guard, not mutation coverage.
  test "future regression: show is allowed in a workspace and encodes queue names safely" do
    assert {output, 0} = command(["show", "--queue", "a\"; raise :bad", "--json"], [{"AIUR_AGENT_WORKSPACE", "/caller"}])
    assert output =~ "RPC:"
    assert output =~ "json: true"
    refute output =~ "raise :bad"
  end

  test "all mutation flags and caller evidence reach RPC with sized add timeout" do
    assert {output, 0} = command(["add", "1", "2", "--queue", "paseo", "--after", "9", "--at", "0"])
    assert output =~ "verb: :add"
    assert output =~ "ids: [\"1\",\"2\"]"
    assert output =~ "after: \"9\""
    assert output =~ "at: 0"
    assert output =~ "caller_agent_workspace:"
    assert output =~ "TIMEOUT:21"
    assert {output, 0} = command(["add", "--build-order", "9", "--queue", "roadmap"])
    assert output =~ "build_order: 9"
    assert {output, 0} = command(["reorder", "1", "--to", "2"])
    assert output =~ "to: 2"
    for verb <- ["hold", "release"], do: assert({_, 0} = command([verb, "--queue", "paseo"]))
  end

  test "order read and mutation and creation ranks are validated and encoded" do
    assert {output, 0} = command(["order"], [{"AIUR_AGENT_WORKSPACE", "/caller"}])
    assert output =~ "verb: :order"
    assert {output, 0} = command(["order", "a\"; raise :bad", "--to", "2"])
    assert output =~ "to: 2"
    refute output =~ "raise :bad"
    assert {_, 64} = command(["order", "wave", "--to", "0"], [{"AIUR_AGENT_WORKSPACE", "/caller"}])
    assert {output, 0} = command(["add", "1", "--queue", "wave", "--rank", "0"])
    assert output =~ "rank: 0"
    assert {output, 0} = command(["add", "--build-order", "9", "--queue", "wave", "--rank", "1"])
    assert output =~ "rank: 1"

    for args <- [["order", "wave"], ["order", "--to", "1"], ["order", "wave", "--to", "-1"], ["add", "1", "--rank", "0"], ["add", "1", "--queue", "wave", "--rank", "-1"]] do
      assert {output, 64} = command(args)
      refute output =~ "RPC:"
    end
  end

  test "feature entries are encoded and cannot be combined with ticket IDs" do
    assert {output, 0} = command(["add", "--feature", "combat", "--queue", "wave", "--rank", "0"])
    assert output =~ "verb: :add"
    assert output =~ "feature: Base.decode64!"
    assert output =~ "rank: 0"

    # A feature set needs no name to take a creation rank.
    assert {output, 0} = command(["add", "--feature", "combat", "--rank", "2"])
    assert output =~ "feature: Base.decode64!"
    assert output =~ "rank: 2"
    assert {_, 64} = command(["add", "1", "--rank", "0"])

    for args <- [
          ["add", "--feature", "combat", "1"],
          ["add", "--feature", "combat", "--after", "9"],
          ["add", "--feature", "combat", "--at", "0"],
          ["add", "--feature", "combat", "--build-order", "9"],
          ["add", "--feature"]
        ] do
      assert {output, 64} = command(args)
      refute output =~ "RPC:"
    end
  end

  test "epic entries are encoded and cannot be combined with other targets" do
    assert {output, 0} = command(["add", "--epic", "world", "--queue", "wave", "--rank", "0"])
    assert output =~ "epic: Base.decode64!"
    assert output =~ "rank: 0"
    assert {output, 0} = command(["add", "--epic", "world"])
    assert output =~ "epic: Base.decode64!"

    for args <- [
          ["add", "--epic", "world", "1"],
          ["add", "--epic", "world", "--at", "0"],
          ["add", "--epic", "world", "--feature", "combat"],
          ["add", "--epic", "world", "--build-order", "9"],
          ["add", "--epic"]
        ] do
      assert {output, 64} = command(args)
      refute output =~ "RPC:"
    end
  end

  test "a failed or timed-out RPC exits non-zero" do
    assert {_, 1} = command(["add", "1"], [{"TEST_QUEUE_RPC_STATUS", "1"}])
    assert {output, 124} = command(["remove", "1"], [{"TEST_QUEUE_RPC_STATUS", "124"}])
    assert output =~ "outcome unknown"
  end

  test "queue set can return an applied result after a slow daemon call" do
    assert {output, 0} = command(["set", "wave", "--start-on", "pr_opened"], [{"TEST_QUEUE_RPC_SECONDS", "27"}])
    assert output =~ "verb: :set"
  end

  # Refusal-only inputs also passed the old show-only parser; valid verb wiring is covered above.
  test "future regression: malformed verbs flags and incompatible targets never attempt RPC" do
    for args <- [
          ["wat"],
          ["add"],
          ["remove", "--queue", "paseo"],
          ["show", "--at", "1"],
          ["hold", "1", "--queue", "paseo"],
          ["reorder", "1"],
          ["add", "1", "--at", "-1"],
          ["add", "1", "--build-order", "9"],
          ["add", "1", "--queue", ""],
          ["add", "1", "1"]
        ] do
      assert {output, 64} = command(args)
      refute output =~ "RPC:"
    end
  end

  defp command(args, overrides \\ []) do
    script = ~S"""
    source "$(dirname "$1")/engine/project.sh"
    source "$1"
    shift
    PWD=${TEST_QUEUE_PWD:-$PWD}
    run_control_rpc() {
      local seconds="${AIUR_CONTROL_RPC_TIMEOUT_SECONDS:-10}"
      echo "RPC:$1 TIMEOUT:$seconds"
      [ "${TEST_QUEUE_RPC_SECONDS:-0}" -lt "$seconds" ] || return 124
      return ${TEST_QUEUE_RPC_STATUS:-0}
    }
    todo_rpc_seconds() { echo $((15 + 3 * $1)); }
    cmd_queue "$@"
    """

    env =
      [
        {"AIUR_AGENT_WORKSPACE", ""},
        {"AIUR_PROJECT_ROOT", ""},
        {"AIUR_REPO_ROOT", ""},
        {"TEST_QUEUE_RPC_STATUS", nil},
        {"TEST_QUEUE_RPC_SECONDS", nil},
        {"PWD", "/tmp"},
        {"AIUR_CONTROL_RPC_TIMEOUT_SECONDS", nil}
      ]
      |> Map.new()
      |> Map.merge(Map.new(overrides))
      |> Map.to_list()

    System.cmd("bash", ["-c", script, "queue-test", @handler | args], cd: "/tmp", env: env, stderr_to_stdout: true)
  end
end
