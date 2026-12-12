defmodule Aiur.Codex.TurnOverrides do
  @moduledoc """
  Per-turn `turn/start` overrides from current ticket labels and routing.

  The runner refreshes the issue before each continuation turn. Reapply
  the explicit settings on the existing thread, falling back to the launch
  settings when the refreshed issue provides no value. Codex retains turn
  overrides for subsequent operator messages delivered on that thread.
  """

  alias Aiur.CodingAgent
  alias Aiur.CodingAgent.ConversationEffort
  alias Aiur.Issue

  @backend "codex"

  @doc "The explicit model and effort to send with a ticket turn."
  @spec params(map(), map()) :: map()
  def params(session, %Issue{} = issue) do
    %{}
    |> put_if("effort", effort(session, issue))
    |> put_if("model", model(session, issue))
  end

  def params(_session, _issue), do: %{}

  @doc "The effort this turn runs at: the per-turn override, else the session's launch effort."
  @spec effort(map(), map()) :: String.t() | nil
  def effort(%{prepared_turn_effort: effort}, _issue), do: effort

  def effort(session, %Issue{} = issue) do
    opts = [worker: true, account: session[:account_name], worker_host: session[:worker_host], workspace: session[:workspace]]
    routed = effort(issue) || Map.get(session, :routed_launch_effort)
    ConversationEffort.resolve!(issue, @backend, model(session, issue), routed, opts) || Map.get(session, :effort)
  end

  def effort(session, _issue), do: Map.get(session, :effort)

  @doc false
  @spec routed_effort(map(), Issue.t()) :: String.t() | nil
  def routed_effort(session, %Issue{} = issue), do: effort(issue) || Map.get(session, :routed_launch_effort) || Map.get(session, :effort)

  @doc false
  @spec model(map(), Issue.t()) :: String.t() | nil
  def model(session, %Issue{} = issue), do: model(issue) || Map.get(session, :model)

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
