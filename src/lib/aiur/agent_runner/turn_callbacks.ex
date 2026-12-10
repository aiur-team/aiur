defmodule Aiur.AgentRunner.TurnCallbacks do
  @moduledoc false

  alias Aiur.AgentRunner.{CheckpointDelivery, MessageHandler, SessionLifecycle}
  alias Aiur.Commands
  alias Aiur.Issue

  @type callbacks :: %{
          on_message: (map() -> :ok),
          on_safe_checkpoint: fun(),
          on_native_reply: fun(),
          on_steer_claim: fun(),
          on_operator_message: fun(),
          on_operator_response: fun(),
          live_opts: keyword()
        }

  @spec build(map(), Issue.t(), keyword()) :: callbacks()
  def build(app_session, %Issue{} = issue, opts) when is_map(app_session) and is_list(opts) do
    backend = SessionLifecycle.session_backend!(app_session)
    recipient = Keyword.get(opts, :recipient)
    orchestrator = Keyword.fetch!(opts, :orchestrator)

    live_opts =
      opts
      |> Keyword.put(:backend, backend)
      |> Keyword.put(:live_conversation_recipient, recipient)
      |> maybe_put_model(app_session)
      |> maybe_put_service_tier(app_session)

    lifecycle_opts =
      live_opts
      |> Keyword.put_new(:attempt_id, Keyword.get(opts, :telemetry_attempt_id))
      |> Keyword.put(:repeated_command_steerer, fn body ->
        Aiur.Orchestrator.send_operator_message(orchestrator, issue.identifier, %{kind: :text, body: body})
      end)

    on_message =
      MessageHandler.build(
        recipient,
        issue,
        Keyword.get(opts, :workspace),
        Keyword.get(opts, :worker_host),
        backend,
        Keyword.get(opts, :turn_id),
        lifecycle_opts
      )

    %{
      on_message: on_message,
      on_steer_claim: CheckpointDelivery.steer_claim_handler(issue, orchestrator, Commands.default_store(), live_opts),
      on_safe_checkpoint:
        CheckpointDelivery.safe_checkpoint_handler(
          issue,
          orchestrator,
          backend,
          Commands.default_store(),
          live_opts
        ),
      on_native_reply: CheckpointDelivery.native_reply_handler(issue, orchestrator, Commands.default_store(), live_opts),
      on_operator_response: CheckpointDelivery.operator_response_handler(issue, orchestrator, live_opts),
      on_operator_message:
        CheckpointDelivery.operator_immediate_handler(
          issue,
          orchestrator,
          Commands.default_store(),
          live_opts
        ),
      live_opts: live_opts
    }
  end

  # A session carries the resolved model on `:model`. Thread it into the
  # headless usage context so per-model attribution (`resolved_model`) survives
  # for every backend instead of only the OpenAI-compatible adapters that can
  # recover it from the provider payload.
  defp maybe_put_model(live_opts, %{model: model}) when is_binary(model) and model != "" do
    Keyword.put_new(live_opts, :resolved_model, model)
  end

  defp maybe_put_model(live_opts, _session), do: live_opts

  defp maybe_put_service_tier(live_opts, %{service_tier: tier}) when is_binary(tier), do: Keyword.put_new(live_opts, :service_tier, tier)
  defp maybe_put_service_tier(live_opts, _session), do: live_opts
end
