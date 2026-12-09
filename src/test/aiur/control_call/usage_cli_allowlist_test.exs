defmodule Aiur.ControlCall.UsageCliAllowlistTest do
  use ExUnit.Case, async: true

  alias Aiur.ControlCall

  test "Codex refresh requires write scope" do
    expression = "Aiur.Usage.CLI.refresh_codex()"
    assert {:ok, %{scope: :write, category: :agents}} = ControlCall.parse(expression)
    assert {:error, :scope_exceeds_max} = ControlCall.parse(expression, max_scope: :read)
  end

  test "allows usage CLI and preserves the legacy GitHub report readers" do
    assert {:ok, %{module: Aiur.Usage.CLI, function: :rpc, args: [nil, false], scope: :read}} =
             ControlCall.parse("Aiur.Usage.CLI.rpc(nil, false)")

    assert {:ok, %{scope: :read}} = ControlCall.parse("Aiur.Usage.CLI.rpc(\"codex\", true)")
    assert {:ok, %{scope: :read}} = ControlCall.parse("Aiur.Usage.CLI.legacy_accounts(true, \"claude\")")
    assert {:ok, %{scope: :read}} = ControlCall.parse("Aiur.TicketUsageCLI.rpc(\"5692\", json: true)")

    assert {:ok, %{scope: :read}} =
             ControlCall.parse("Aiur.AgentControlCLI.github_cost(budget: \"core\", format: :records, json: true)")

    assert {:ok, %{scope: :read}} = ControlCall.parse("Aiur.AgentControlCLI.github_usage(json: true)")
    assert {:error, :non_literal_argument} = ControlCall.parse("Aiur.Usage.CLI.rpc(:codex, true)")

    for expression <- [
          "Aiur.AgentControlCLI.usage()",
          "Aiur.AgentControlCLI.accounts(true)"
        ] do
      assert {:error, :denied_remote} = ControlCall.parse(expression), expression
    end

    assert {:error, :non_literal_argument} = ControlCall.parse("Aiur.TicketUsageCLI.rpc(\"0\", json: true)")
  end
end
