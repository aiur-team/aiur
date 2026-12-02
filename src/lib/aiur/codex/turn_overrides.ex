defmodule Aiur.Codex.TurnOverrides do
  @moduledoc """
  Per-turn `turn/start` overrides from current ticket labels and routing.

  The runner refreshes the issue before each continuation turn. Reapply
  the explicit settings on the existing thread, falling back to the launch
  settings when the refreshed issue provides no value. Codex retains turn
  overrides for subsequent operator messages delivered on that thread.
  """

  alias Aiur.CodingAgent
  alias Aiur.Issue

  @backend "codex"

  @doc "The explicit model and effort to send with a ticket turn."
  @spec params(map(), map()) :: map()
  def params(session, %Issue{} = issue) do
    %{}
    |> put_if("effort", effort(session, issue))
    |> put_if("model", model(issue) || Map.get(session, :model))
  end

  def params(_session, _issue), do: %{}

  @doc "The effort this turn runs at: the per-turn override, else the session's launch effort."
  @spec effort(map(), map()) :: String.t() | nil
  def effort(session, issue), do: effort(issue) || Map.get(session, :effort)

  defp effort(%Issue{} = issue) do
    effort = CodingAgent.effort_for(issue)
    if effort in CodingAgent.efforts(@backend), do: effort
  end

  defp effort(_issue), do: nil

  defp model(issue) do
    with model when is_binary(model) <- CodingAgent.model_for(issue),
         @backend <- CodingAgent.backend_for(issue) do
      CodingAgent.resolve_model(@backend, model)
    else
      _ -> nil
    end
  end

  defp put_if(params, _key, nil), do: params
  defp put_if(params, key, value), do: Map.put(params, key, value)
end
