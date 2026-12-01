defmodule Aiur.DecisionStore.CorruptionAttention do
  @moduledoc false

  alias Aiur.Signal

  @topic "system.decision_store.corrupted"
  @delay_ms :timer.minutes(5)

  @spec reconcile(map()) :: map()
  def reconcile(%{health: {:corrupt, _, _}, corruption_attention: nil} = state) do
    if active?() do
      %{state | corruption_attention: :raised}
    else
      token = make_ref()
      state.dispatch_scheduler.(self(), {:decision_store_corruption_attention, token}, @delay_ms)
      %{state | corruption_attention: token}
    end
  end

  def reconcile(%{writable?: true} = state) do
    if state.corruption_attention == :raised do
      Signal.alert(@topic <> ".resolved", message: "The Command journal is writable again.", needs_attention: false)
    end

    %{state | corruption_attention: nil}
  end

  def reconcile(state), do: state

  @spec report(map(), reference()) :: map()
  def report(%{health: {:corrupt, line, _reason}, corruption_attention: token} = state, token) when is_reference(token) do
    Signal.alert(@topic,
      message: "The Command journal has been read-only for five minutes. Run aiur commands repair.",
      reason: "Journal record #{line} failed verification. Command lists may be incomplete.",
      needs_attention: true,
      severity: "warning"
    )

    %{state | corruption_attention: :raised}
  end

  def report(state, _token), do: state

  defp active? do
    Enum.any?(Signal.active_attention_alerts(), &(&1["topic"] == @topic))
  end
end
