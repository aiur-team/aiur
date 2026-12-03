defmodule Aiur.Webhooks.Status do
  @moduledoc false

  alias Aiur.Protocol.ObservationAge
  alias Aiur.Webhooks.ModeRegistry

  @spec print() :: :ok
  def print do
    IO.puts(line(ModeRegistry.list(), DateTime.utc_now()))
  catch
    :exit, _reason -> IO.puts("WEBHOOKS unavailable")
  end

  @spec line([Aiur.Webhooks.DeliveryMode.t()], DateTime.t()) :: String.t()
  def line([], _now), do: "WEBHOOKS no configured repositories"

  def line(modes, now) do
    "WEBHOOKS " <> Enum.map_join(modes, ", ", &"#{&1.repo} last delivery #{age(&1.last_delivery_at, now)}")
  end

  defp age(nil, _now), do: "never"
  defp age(at, now), do: "#{ObservationAge.short_label(max(DateTime.diff(now, at), 0))} ago"
end
