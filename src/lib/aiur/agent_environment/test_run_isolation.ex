defmodule Aiur.AgentEnvironment.TestRunIsolation do
  @moduledoc false

  alias Aiur.GitHub.Config, as: GitHubConfig

  @spec remote_github_budget_exports() :: String.t()
  def remote_github_budget_exports do
    {scoped?, root_exports} = budget_root_exports()

    # #5701: under daemon publication agents get the budget root but no credential path.
    cond do
      GitHubConfig.daemon_publication?() ->
        root_exports <> "unset AIUR_GITHUB_CREDENTIAL_FILE\n"

      scoped? ->
        root_exports <> "export AIUR_GITHUB_CREDENTIAL_FILE=\"$AIUR_GITHUB_BUDGET_ROOT/agent-token\"\n"

      true ->
        root_exports <>
          "export AIUR_GITHUB_CREDENTIAL_FILE='~/.aiur/github-budget/agent-token'\n" <>
          "AIUR_GITHUB_CREDENTIAL_FILE=\"$HOME/${AIUR_GITHUB_CREDENTIAL_FILE#\\~/}\"\nexport AIUR_GITHUB_CREDENTIAL_FILE\n"
    end
  end

  defp budget_root_exports do
    case {System.get_env("AIUR_DEV_TEST_TICKET_IDS"), System.get_env("AIUR_DEV_TEST_RUN_ID")} do
      {scope, run_id} when is_binary(scope) and scope != "" ->
        run_id =
          if is_binary(run_id) and Regex.match?(~r/\Aaiur-test-budget\.[A-Za-z0-9_-]+\z/, run_id),
            do: run_id,
            else: "unbound-#{System.unique_integer([:positive])}"

        {true, "export AIUR_GITHUB_BUDGET_ROOT=\"$HOME/.aiur/test-sandboxes/#{run_id}/github-budget\"\n"}

      _ordinary_run ->
        {false,
         "export AIUR_GITHUB_BUDGET_ROOT='~/.aiur/github-budget'\n" <>
           "AIUR_GITHUB_BUDGET_ROOT=\"$HOME/${AIUR_GITHUB_BUDGET_ROOT#\\~/}\"\nexport AIUR_GITHUB_BUDGET_ROOT\n"}
    end
  end
end
