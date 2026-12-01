defmodule Aiur.AgentRunner.GitHubOutage do
  @moduledoc false

  @outage_attention_after_ms 900_000

  @doc false
  @spec retryable?(term()) :: boolean()
  def retryable?(reason) do
    reason = unwrap_auth_preflight(reason)

    is_nil(Aiur.LocalBudgetHold.reason(reason)) and Aiur.GitHub.Access.retryable_github_error?(reason) and
      not rate_limited?(reason)
  end

  defp unwrap_auth_preflight({:github_auth_preflight_failed, %{detail: detail}}), do: unwrap_auth_preflight(detail)
  defp unwrap_auth_preflight(reason), do: reason

  @doc false
  @spec maybe_alert(String.t(), integer(), integer(), boolean()) :: boolean()
  def maybe_alert(identifier, outage_since_ms, now_ms, alerted?) do
    if not alerted? and now_ms - outage_since_ms >= @outage_attention_after_ms do
      message = "GitHub has been unavailable for at least 15 minutes for ticket=#{identifier}; its claim is retained and retries continue."

      Aiur.Signal.agent_alert("ticket.#{identifier}.agent.github_outage", message,
        issue: identifier,
        reason: message,
        needs_attention: true,
        severity: "warning"
      )

      true
    else
      alerted?
    end
  end

  defp rate_limited?({:github, :rate_limited, _details}), do: true
  defp rate_limited?(_reason), do: false
end
