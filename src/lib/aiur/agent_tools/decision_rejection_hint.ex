defmodule Aiur.AgentTools.DecisionRejectionHint do
  @moduledoc false

  import Kernel, except: [apply: 2]

  @runtime_fields [:agent_family, :backend, :requested_model, :resolved_model, :session_id, :attempt_id]

  @spec apply(map(), term()) :: map()
  def apply(error, {:decision_rejected, reason}), do: apply(error, reason)

  def apply(error, {:decision_invalid, {:provenance, {field, reason}}}),
    do: runtime_hint(error, field, reason)

  def apply(error, {:provenance, {field, reason}}), do: runtime_hint(error, field, reason)
  def apply(error, _reason), do: error

  defp runtime_hint(error, field, reason) when field in @runtime_fields do
    Map.put(
      error,
      "message",
      "Decision request was rejected because session runtime provenance field `#{field}` " <>
        "failed validation (#{reason}). This value is captured from the agent session, " <>
        "not the decision payload; retrying the same request will not fix it."
    )
  end

  defp runtime_hint(error, _field, _reason), do: error
end
