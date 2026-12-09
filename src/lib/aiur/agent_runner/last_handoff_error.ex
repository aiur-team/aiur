defmodule Aiur.AgentRunner.LastHandoffError do
  @moduledoc "Remembers the latest refused handoff per ticket so the empty-dispatch breaker can name it (#8831)."

  @key :aiur_last_handoff_error

  @spec note(String.t(), term()) :: :ok
  def note(identifier, reason) when is_binary(identifier), do: :persistent_term.put({@key, identifier}, describe(reason))

  @spec fetch(String.t()) :: String.t()
  def fetch(identifier), do: :persistent_term.get({@key, identifier}, "none recorded")

  defp describe({_reason, message}) when is_binary(message), do: message
  defp describe(reason), do: inspect(reason)
end
