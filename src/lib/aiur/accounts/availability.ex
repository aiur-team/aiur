defmodule Aiur.Accounts.Availability do
  @moduledoc """
  Drops accounts whose latest usage probe says they are signed out, or that
  failed 3 probes in a row, but only while another account remains: a stuck
  account must never stall dispatch (#8452).
  """

  alias Aiur.Accounts.UsageReadings

  @unavailable_after_failures 3

  @spec skip_unavailable(String.t(), [String.t() | nil]) :: [String.t() | nil]
  def skip_unavailable(harness, names) do
    case Enum.reject(names, &unavailable?(harness, &1)) do
      [] -> names
      available -> available
    end
  end

  @doc "Whether the latest usage probe says this account cannot be used now."
  @spec unavailable?(String.t(), String.t() | nil) :: boolean()
  def unavailable?(_harness, nil), do: false

  def unavailable?(harness, name) do
    case UsageReadings.snapshot(harness, [name]) do
      %{^name => %{reading: nil, reason: reason} = entry} when not is_nil(reason) ->
        UsageReadings.signed_out?(reason) or Map.get(entry, :consecutive_failures, 0) >= @unavailable_after_failures

      _ ->
        false
    end
  end
end
