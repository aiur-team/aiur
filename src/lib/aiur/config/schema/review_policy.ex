defmodule Aiur.Config.Schema.ReviewPolicy do
  @moduledoc false
  @classes ~w(docs tests quarantine)

  @spec validate(atom(), map()) :: [{atom(), String.t()}]
  def validate(field, policy) do
    if valid_setting?(Map.drop(policy, ["tickets", "exempt_classes", "reviewer"])) and
         valid_exemptions?(Map.get(policy, "exempt_classes", []), policy["reviewer"]) and
         valid_tickets?(Map.get(policy, "tickets", %{}), policy["mode"]),
       do: [],
       else: [
         {field,
          "expected mode (required or off), a nonempty basis, optional tickets, and a reviewer login for exempt_classes (docs, tests, quarantine); " <>
            "an off override under required needs a pull_request number"}
       ]
  end

  defp valid_exemptions?([], nil), do: true

  defp valid_exemptions?(classes, reviewer) when is_list(classes) and is_binary(reviewer) do
    Enum.all?(classes, &(&1 in @classes)) and Enum.uniq(classes) == classes and Regex.match?(~r/\A[A-Za-z0-9][A-Za-z0-9-]{0,38}\z/, reviewer)
  end

  defp valid_exemptions?(_, _), do: false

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
