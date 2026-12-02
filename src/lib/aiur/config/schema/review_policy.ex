defmodule Aiur.Config.Schema.ReviewPolicy do
  @moduledoc false
  @classes ~w(docs tests quarantine)

  @agent_keys ["reviewer", "agent_review_fix_up_to_priority", "always_human_paths"]

  @spec validate(atom(), map()) :: [{atom(), String.t()}]
  def validate(field, policy) do
    {agent, gate} = Map.split(policy, @agent_keys)

    agent_errors(field, agent) ++ gate_errors(field, gate)
  end

  # The agent-review keys may stand alone; a policy without them keeps the mode/basis contract.
  defp gate_errors(_field, gate) when map_size(gate) == 0, do: []

  defp gate_errors(field, gate) do
    if valid_setting?(Map.drop(gate, ["tickets", "exempt_classes", "exempt_reviewer"])) and
         valid_exemptions?(Map.get(gate, "exempt_classes", []), gate["exempt_reviewer"]) and
         valid_tickets?(Map.get(gate, "tickets", %{}), gate["mode"]),
       do: [],
       else: [
         {field,
          "expected mode (required or off), a nonempty basis, optional tickets, and an exempt_reviewer login when exempt_classes are enabled; an off override under required needs a pull_request number"}
       ]
  end

  defp valid_exemptions?([], nil), do: true

  defp valid_exemptions?(classes, reviewer) when is_list(classes) and is_binary(reviewer) do
    Enum.all?(classes, &(&1 in @classes)) and Enum.uniq(classes) == classes and Regex.match?(~r/\A[A-Za-z0-9][A-Za-z0-9-]{0,38}\z/, reviewer)
  end

  defp valid_exemptions?(_, _), do: false

  defp agent_errors(field, agent) do
    [
      {Map.get(agent, "reviewer", "human") in ["human", "agent"], "reviewer must be human or agent"},
      {valid_priority?(Map.get(agent, "agent_review_fix_up_to_priority", 1)), "agent_review_fix_up_to_priority must be an integer of 1 or more"},
      {valid_paths?(Map.get(agent, "always_human_paths", [])), "always_human_paths must be a list of non-empty path globs"}
    ]
    |> Enum.reject(&elem(&1, 0))
    |> Enum.map(&{field, elem(&1, 1)})
  end

  defp valid_priority?(value), do: is_integer(value) and value >= 1
  defp valid_paths?(paths), do: is_list(paths) and Enum.all?(paths, &(is_binary(&1) and String.trim(&1) != ""))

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
