defmodule Aiur.Commands.Dismissal do
  @moduledoc "Runs operator notifications after a durable Command dismissal."

  alias Aiur.{Commands, Decision, Issue, Orchestrator}

  @spec notify(map(), keyword()) :: :ok
  def notify(%{status: :accepted, decision: decision}, opts) do
    if attention = opts[:attention], do: resolve_attention(decision, attention)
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

  defp notify_worker(%{ticket: %{identifier: identifier}}, server) when is_binary(identifier) do
    _ =
      Orchestrator.send_operator_message(server, identifier, %{
        kind: :text,
        body: "Your Command was dismissed by the operator. Use your judgement and proceed with the best-supported option."
      })

    :ok
  end

  defp notify_worker(_decision, _server), do: :ok
end
