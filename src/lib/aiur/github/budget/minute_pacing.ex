defmodule Aiur.GitHub.Budget.MinutePacing do
  @moduledoc false

  alias Aiur.GitHub.{Budget, CredentialHeadroom, CredentialSelector}
  alias Aiur.GitHub.Budget.Settings
  alias Aiur.GitHub.Quota.Windows

  @sample_max_age_seconds 120

  @spec args(map(), keyword()) :: [String.t()]
  def args(request, opts) do
    expires_at = if daemon_read?(request, opts), do: exemption_expiry(request, opts), else: 0
    ["--minute-exempt-until-ms", Integer.to_string(expires_at)]
  end

  defp daemon_read?(request, opts) do
    String.starts_with?(Settings.consumer_identity(opts), "daemon:") and CredentialSelector.intent(request) == :read
  end

  defp exemption_expiry(request, opts) do
    case Budget.request_resource(request) do
      "none" -> System.system_time(:millisecond) + @sample_max_age_seconds * 1_000
      resource -> request |> window(resource, opts) |> headroom_expiry()
    end
  end

  defp headroom_expiry(%{limit: limit, remaining: remaining, reset_at: reset, observed_at: observed}) when remaining * 2 > limit do
    min(DateTime.to_unix(reset, :millisecond), DateTime.to_unix(observed, :millisecond) + @sample_max_age_seconds * 1_000)
  end

  defp headroom_expiry(_window), do: 0

  @spec parse_wait(String.t(), atom(), map(), keyword()) :: {:ok, pos_integer(), map() | atom()} | :error
  def parse_wait(metadata, :minute_budget, request, opts) do
    with [delay, used, limit] <- String.split(metadata),
         {delay, ""} when delay > 0 <- Integer.parse(delay),
         {used, ""} when used >= 0 <- Integer.parse(used),
         {limit, ""} when limit > 0 <- Integer.parse(limit) do
      window = window(request, Budget.request_resource(request), opts)

      {:ok, delay,
       %{
         reason: :shared_budget,
         local_minute_used: used,
         local_minute_limit: limit,
         github_remaining: window && window.remaining,
         github_limit: window && window.limit,
         github_reset_at: window && window.reset_at,
         github_observed_at: window && window.observed_at
       }}
    else
      _invalid -> :error
    end
  end

  def parse_wait(milliseconds, reason, _request, _opts) do
    case Integer.parse(String.trim(milliseconds)) do
      {delay, ""} when delay > 0 -> {:ok, delay, reason}
      _invalid -> :error
    end
  end

  defp window(request, resource, opts) do
    key = Keyword.get(opts, :credential_key) || Budget.token_key(Map.get(request, :token))
    CredentialHeadroom.window(key, Windows.route_specific_resource(resource, request))
  end
end
