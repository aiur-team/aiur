defmodule AiurWeb.CommandDismissal do
  @moduledoc "Runs operator notifications after a durable Command dismissal."

  alias Aiur.{Commands, Decision, Issue, Orchestrator, Project}

  require Logger

  @doc "Requires a repository-bound grant when the HTTP request runs in projects mode."
  @spec authorize_scope(map()) :: :ok | {:error, :not_found}
  def authorize_scope(%{project: project}) when is_binary(project) do
    if project == Project.Context.current_id(), do: :ok, else: {:error, :not_found}
  end

  def authorize_scope(_unbound_scope) do
    if is_nil(Project.Context.current_id()) and is_nil(Process.whereis(Project.Supervisors)) and Project.Registry.project_ids() == [],
      do: :ok,
      else: {:error, :not_found}
  end

  @spec notify_scoped(map(), map(), keyword()) :: :ok
  def notify_scoped(result, scope, opts) do
    # The legacy attention registry keys by bare ticket number.
    attention = if is_nil(scope[:project]), do: Commands.default_attention()
    notify(result, attention: attention, orchestrator: opts[:orchestrator])
  end

  @spec notify(map(), keyword()) :: :ok
  def notify(%{status: :accepted, decision: decision}, opts) do
    if attention = opts[:attention] do
      log_failure(resolve_attention(decision, attention), decision, :attention_resolution)
    end

    notify_worker(decision, opts[:orchestrator] || Orchestrator.server())
  end

  def notify(%{status: :duplicate}, _opts), do: :ok

  @spec resolve_attention(Decision.t(), GenServer.server()) :: :ok | {:error, :attention_registry_unavailable}
  def resolve_attention(%{legacy_attention: %{slug: slug}, ticket: ticket}, server) when is_binary(slug) do
    issue = %Issue{identifier: ticket.identifier, title: ticket.title, url: ticket.url}
    Commands.resolve_attention(server, issue, slug)
  catch
    :exit, _reason -> {:error, :attention_registry_unavailable}
  end

  def resolve_attention(_decision, _server), do: :ok

  defp notify_worker(%{ticket: %{identifier: identifier}, decision_id: id, version: version} = decision, server) when is_binary(identifier) do
    result =
      Orchestrator.send_operator_message(server, identifier, %{
        kind: :text,
        body:
          "Your Command #{id} (version #{version}) was dismissed by the operator. " <>
            "Use your judgement and proceed with the best-supported option if you are still waiting on that version."
      })

    log_failure(result, decision, :worker_notification)
  end

  defp notify_worker(_decision, _server), do: :ok

  defp log_failure({:error, reason}, decision, effect) do
    code = if is_atom(reason), do: reason, else: :unknown
    Logger.warning("aiur_command_dismissal failed=#{effect} ticket=#{decision.ticket.identifier} decision_id=#{decision.decision_id} version=#{decision.version} reason=#{code}")
  end

  defp log_failure(_success, _decision, _effect), do: :ok
end
