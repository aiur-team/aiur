defmodule Aiur.Config.Schema.ReviewPolicy do
  @moduledoc false

  @spec validate(atom(), map()) :: [{atom(), String.t()}]
  def validate(field, policy) do
    if valid_setting?(Map.delete(policy, "tickets")) and valid_tickets?(Map.get(policy, "tickets", %{}), policy["mode"]),
      do: [],
      else: [{field, "expected mode (required or off), a nonempty basis, and optional tickets; an off override under required needs a pull_request number"}]
  end

  defp valid_setting?(%{"mode" => mode, "basis" => basis} = setting)
       when map_size(setting) == 2 and mode in ["required", "off"] and is_binary(basis),
       do: byte_size(basis) <= 120 and Regex.match?(~r/^\S(?:[^\r\n]*\S)?$/u, basis)

  defp valid_setting?(_), do: false

  defp valid_tickets?(tickets, mode) when is_map(tickets) do
    Enum.all?(tickets, fn {key, setting} -> is_binary(key) and Regex.match?(~r/^[1-9][0-9]*$/, key) and valid_override?(setting, mode) end)
  end

  defp valid_tickets?(_, _), do: false

  defp valid_override?(%{"mode" => "off", "pull_request" => pr} = setting, "required") when is_integer(pr) and pr > 0,
    do: valid_setting?(Map.delete(setting, "pull_request"))

  defp valid_override?(%{"mode" => "off"}, "required"), do: false
  defp valid_override?(setting, _mode), do: valid_setting?(setting)
end
