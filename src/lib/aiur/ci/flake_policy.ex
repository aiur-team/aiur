defmodule Aiur.CI.FlakePolicy do
  @moduledoc false

  @spec suspected_marker() :: String.t()
  def suspected_marker, do: "<!-- aiur-suspected-flake -->"

  @spec retry?(non_neg_integer(), non_neg_integer()) :: boolean()
  def retry?(used, limit), do: allowed?(["retry", to_string(used), to_string(limit)])

  @spec suspected?(map(), map()) :: boolean()
  def suspected?(failed, passed), do: allowed?(["suspected" | fields(failed) ++ fields(passed)])

  @spec repair_verified?(pos_integer(), [map()]) :: boolean()
  def repair_verified?(required, attempts), do: allowed?(["repair", to_string(required) | Enum.flat_map(attempts, &fields/1)])

  defp fields(observation), do: Enum.map(~w(head inputs run attempt verdict), &to_string(observation[&1]))

  defp allowed?(args) do
    case System.cmd(Application.app_dir(:aiur, "priv/flake-policy"), args) do
      {_, 0} -> true
      {_, _} -> false
    end
  end
end
