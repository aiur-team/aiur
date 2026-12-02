defmodule Aiur.TicketDetail.Live do
  @moduledoc """
  Whether the ticket's worker is running, from the orchestrator snapshot.
  Only the backend and the last activity time leave here: the worker's last
  message is transcript text and is never exposed.
  """

  @spec read(String.t()) :: map()
  def read(identifier) do
    case AiurWeb.Presenter.issue_payload(identifier, Aiur.Project.whereis(Aiur.Orchestrator), 1_000) do
      {:ok, %{status: "running", running: running}} when is_map(running) ->
        %{"running" => true, "backend" => running[:backend], "last_activity_at" => running[:last_event_at]}

      _not_running ->
        %{"running" => false}
    end
  catch
    :exit, _reason -> %{"running" => false}
  end
end
