defmodule Aiur.WorkflowEngine.StageRoute do
  @moduledoc """
  Runs a ticket's current workflow work stage on the backend and model its `route` names.

  The route becomes a `model:` override for this dispatch only, so the normal routing reads it.
  A route that does not resolve to a dispatchable backend falls back to normal routing; the
  fallback and its reason are logged and recorded on the dispatch lifecycle record.
  """

  require Logger

  alias Aiur.{CodingAgent, Issue}
  alias Aiur.WorkflowEngine.StageRelease

  @type t :: %{stage: String.t(), attempt: String.t(), route: map(), backend: String.t() | nil, reason: :workflow_stage_route | :route_unavailable}

  @doc "The route of the ticket's single current work stage and whether it resolves, or nil."
  @spec resolve(Issue.t()) :: t() | nil
  def resolve(%Issue{id: id}) do
    case StageRelease.lookup(id) do
      %{stages: [%{"route" => %{} = route} = stage]} ->
        resolved = CodingAgent.override_backend(%Issue{labels: [label(route)]})
        backend = if resolved && resolved == (route["backend"] || resolved), do: resolved
        reason = if backend, do: :workflow_stage_route, else: :route_unavailable
        %{stage: stage["stage"], attempt: stage["attempt"], route: route, backend: backend, reason: reason}

      _ ->
        nil
    end
  end

  @doc "Puts the stage route ahead of the ticket's own `model:` labels, or leaves the issue unchanged."
  @spec pin(Issue.t()) :: Issue.t()
  def pin(%Issue{} = issue) do
    case resolve(issue) do
      %{backend: backend, stage: stage, route: route} when is_binary(backend) ->
        Logger.info("Workflow stage route: #{issue.identifier} stage=#{stage} backend=#{backend} route=#{inspect(route)}")
        %{issue | labels: [label(route) | issue.labels]}

      %{stage: stage, route: route} ->
        Logger.warning("Workflow stage route unavailable; using normal routing: #{issue.identifier} stage=#{stage} route=#{inspect(route)}")
        issue

      nil ->
        issue
    end
  end

  defp label(route), do: "model:" <> Enum.join(Enum.reject([route["backend"], route["model"]], &is_nil/1), "-")
end
