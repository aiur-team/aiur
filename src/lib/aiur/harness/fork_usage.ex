defmodule Aiur.Harness.ForkUsage do
  @moduledoc false

  alias Aiur.Usage.Headless.Emitter

  @spec record(String.t(), map(), String.t(), map()) :: :ok
  def record(backend, session, fork_id, usage) do
    if payload = payload(backend, usage) do
      Emitter.observe(%{tracker_identity: session[:identity]}, backend, %{payload: payload},
        backend: backend,
        session_id: fork_id,
        turn_id: fork_id,
        request_id: fork_id,
        requested_model: session[:model],
        query_source: "fork"
      )
    end

    :ok
  end

  defp payload("codex", %{tokens: tokens}) when is_map(tokens), do: %{"method" => "turn/completed", "usage" => tokens}

  defp payload(_backend, _usage), do: nil
end
