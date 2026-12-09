defmodule Aiur.WorkflowEngine.Host do
  @moduledoc false

  alias Aiur.Issue
  alias Aiur.Orchestrator.DispatchPolicy
  alias Aiur.Tracker
  alias Aiur.WorkflowEngine.{Commands, RequestContext}
  alias Aiur.Yaml

  @spec reply(map(), map()) :: map()
  def reply(request, host) do
    case dispatch(request, host) do
      {:ok, value} -> %{host_reply: value}
      :ok -> %{host_reply: nil}
      :pending -> %{host_reply: nil}
      {:error, reason} when reason in [:not_found, :terminal_ticket] -> %{host_reply: nil, error: reason}
      {:error, _reason} -> %{host_reply: nil, error: :workflow_host_unavailable}
    end
  catch
    :exit, _reason -> %{host_reply: nil, error: :workflow_host_unavailable}
  end

  defp dispatch(%{"op" => "parse_yaml", "source" => source}, _host) do
    case Yaml.read_from_string(source) do
      {:ok, value} -> {:ok, value}
      {:error, _reason} -> {:ok, nil}
    end
  end

  defp dispatch(%{"op" => "open_ticket", "id" => id}, _host) do
    with {:ok, [%Issue{id: ^id} = issue]} <- Tracker.fetch_issue_states_by_ids([id]),
         false <- DispatchPolicy.terminal_issue_state?(issue.state, DispatchPolicy.terminal_state_set()) do
      {:ok, Map.take(issue, [:id, :identifier, :title, :url])}
    else
      {:ok, _} -> {:error, :not_found}
      true -> {:error, :terminal_ticket}
      {:error, _} = error -> error
    end
  end

  defp dispatch(%{"op" => "request_time", "conversation_id" => id, "pos" => pos}, host), do: host.request_time.(id, pos)

  defp dispatch(%{"op" => "request", "ticket" => ticket, "attempt" => attempt, "gate" => gate} = request, host),
    do: Commands.request(ticket, attempt, gate, request["targets"], request["evidence"], host.commands)

  defp dispatch(%{"op" => "outcome", "id" => id}, host), do: Commands.outcome(id, host.commands)
  defp dispatch(%{"op" => "retire", "id" => id}, host), do: Commands.retire(id, host.commands)

  defp dispatch(%{"op" => "request_context", "ticket" => %{"identifier" => identifier}}, host), do: RequestContext.comments(identifier, host.comments)
  defp dispatch(%{"op" => "verify_evidence", "ticket" => %{"id" => id}, "head" => head}, host), do: RequestContext.evidence(id, head, host.evidence)

  defp dispatch(%{"op" => "publish", "kind" => kind, "identifier" => ticket, "payload" => payload}, host) do
    payload = Map.put(payload, "project", Tracker.project_identity())

    case host.publish.(workflow_topic(ticket, kind), payload, bypass_contamination: true) do
      {:ok, _, _} -> :ok
      result -> {:error, {:workflow_event, result}}
    end
  end

  defp workflow_topic(ticket, "entered"), do: "ticket.#{ticket}.workflow.stage.entered"
  defp workflow_topic(ticket, "exited"), do: "ticket.#{ticket}.workflow.stage.exited"
  defp workflow_topic(ticket, "wait.started"), do: "ticket.#{ticket}.workflow.wait.started"
  defp workflow_topic(ticket, "wait.ended"), do: "ticket.#{ticket}.workflow.wait.ended"
  defp workflow_topic(ticket, "review.round"), do: "ticket.#{ticket}.workflow.review.round"
  defp workflow_topic(ticket, "deploy"), do: "ticket.#{ticket}.workflow.deploy"
  defp workflow_topic(ticket, "verify"), do: "ticket.#{ticket}.workflow.verify"
  defp workflow_topic(ticket, "artifacts.captured"), do: "ticket.#{ticket}.workflow.artifacts.captured"
end
