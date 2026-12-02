defmodule Aiur.Harness.ForkUsage do
  @moduledoc false

  alias Aiur.Usage.Headless.Emitter

  @spec record(String.t(), map(), String.t(), map()) :: :ok
  def record("claude-repl", session, fork_id, %{requests: requests}) do
    Enum.each(requests, fn request ->
      observe("claude", session, fork_id, request.id, %{usage: request.tokens}, request.model)
    end)
  end

  def record("codex", session, fork_id, %{tokens: tokens}) when is_map(tokens) do
    observe("codex", session, fork_id, fork_id, %{"method" => "turn/completed", "usage" => tokens}, session[:model])
  end

  def record(_backend, _session, _fork_id, _usage), do: :ok

  defp observe(backend, session, fork_id, request_id, payload, model) do
    Emitter.observe(%{tracker_identity: session[:identity]}, backend, %{payload: payload},
      backend: backend,
      session_id: fork_id,
      turn_id: fork_id,
      request_id: request_id,
      requested_model: session[:model],
      resolved_model: model,
      query_source: "fork"
    )

    :ok
  end
end
