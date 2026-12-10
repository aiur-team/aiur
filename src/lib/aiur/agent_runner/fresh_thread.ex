defmodule Aiur.AgentRunner.FreshThread do
  @moduledoc """
  Keeps a concluded worker thread from being resumed.

  Requeued tickets resumed a thread that had already concluded its work: each turn
  ended in seconds with no change, and the no-op bound sent the ticket to
  `agent:error` (OGM core #1433).
  """

  require Logger

  alias Aiur.AgentRunner.TurnLoop
  alias Aiur.{Issue, SessionHandle}

  @restart_after_noops 2

  @doc """
  Forgets the stored thread after a no-op turn, so the next dispatch starts a fresh
  thread from the workpad and branch. The live session is unaffected.
  """
  @spec forget(Issue.t() | term()) :: :ok
  def forget(%Issue{identifier: identifier}) when is_binary(identifier) do
    SessionHandle.drop_thread(identifier)
  rescue
    error -> Logger.warning("Could not forget the concluded thread for #{identifier}: #{inspect(error)}")
  end

  def forget(_issue), do: :ok

  @doc """
  Ends the run of a resumed thread after consecutive empty turns, before the no-op
  bound can fail the ticket. The thread is already forgotten, so the redispatch
  starts fresh; a fresh thread is never restarted, so the ordinary bound still ends a
  ticket with no work.
  """
  @spec restart(map(), map(), Issue.t(), map()) :: {:handoff, term()} | :none
  def restart(turn_context, %{resumed: true}, issue, %{consecutive_noops: noops}) when noops >= @restart_after_noops do
    Logger.warning(
      "aiur_autonomous_loop phase=fresh_thread_restart identifier=#{issue.identifier} turn=#{turn_context.turn_number} noop_turns=#{noops}; resumed thread concluded with no work, returning control for a fresh thread"
    )

    {:handoff, TurnLoop.return_completed(turn_context, issue)}
  end

  def restart(_turn_context, _app_session, _issue, _progress), do: :none
end
