defmodule Aiur.AgentRunner.GitHubOutageTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentRunner.GitHubOutage

  test "unwraps auth preflight transport and server failures but still excludes rate limits" do
    assert GitHubOutage.retryable?({:github_auth_preflight_failed, %{detail: {:github, :transport, %{reason: :econnreset}}}})
    assert GitHubOutage.retryable?({:github_auth_preflight_failed, %{detail: {:github, :http, %{status: 503}}}})
    refute GitHubOutage.retryable?({:github_auth_preflight_failed, %{detail: {:github, :rate_limited, %{}}}})
    refute GitHubOutage.retryable?({:github_auth_preflight_failed, %{detail: {:github, :permission, %{}}}})
  end
end
