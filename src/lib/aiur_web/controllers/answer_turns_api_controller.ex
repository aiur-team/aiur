defmodule AiurWeb.AnswerTurnsApiController do
  @moduledoc "Authenticated private answer turns for host apps. The caller's client token name is the turn's scope."
  use Phoenix.Controller, formats: [:json]

  alias AiurWeb.{AnswerTurns, EndpointConfig}

  plug(AiurWeb.ProjectScope, :required)

  @spec show(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def show(conn, _params), do: respond(conn, AnswerTurns.availability(opts()))

  @spec create(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def create(conn, %{"thread_ref" => ref} = params) do
    case scoped(conn, &AnswerTurns.ask(&1, ref, params, opts())) do
      {:ok, %{"status" => "pending"} = turn} -> conn |> put_status(202) |> respond(turn)
      result -> result(conn, result)
    end
  end

  @spec thread(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def thread(conn, %{"thread_ref" => ref}), do: result(conn, scoped(conn, &AnswerTurns.thread(&1, ref, opts())))

  @spec reservation(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def reservation(conn, %{"reservation_id" => id}), do: result(conn, scoped(conn, &AnswerTurns.reservation(&1, id, opts())))

  defp scoped(%{assigns: %{token_name: name}}, callback) when is_binary(name), do: callback.(name)
  defp scoped(_conn, _callback), do: {:error, :unauthorized}

  defp opts, do: EndpointConfig.get(:answer_turn_opts) || []

  defp result(conn, {:ok, payload}), do: respond(conn, payload)
  defp result(conn, {:error, reason}), do: error(conn, reason)

  defp respond(conn, payload), do: conn |> put_resp_header("cache-control", "no-store") |> json(payload)

  @errors %{
    unauthorized: {401, "A client bearer token is required"},
    not_found: {404, "Not found for this client"},
    invalid_thread_ref: {422, "Use a thread_ref of 1-128 letters, digits, . _ : or -"},
    invalid_request_id: {422, "Use a request_id of 1-128 letters, digits, . _ : or -"},
    invalid_message: {422, "Send message_id, an ISO 8601 sent_at and 1-32000 bytes of text"},
    invalid_budget: {422, "Send budget with reservation_id, a positive amount and currency USD"},
    budget_required: {402, "Send a per-turn budget reservation"},
    budget_exhausted: {402, "The reservation cannot cover the smallest answer for this thread"},
    request_conflict: {409, "This request_id was used with a different payload"},
    reservation_used: {409, "This reservation already funds another turn; use a new reservation_id"},
    turn_in_progress: {409, "Another turn in this thread is still pending"},
    answer_turn_route_unset: {503, "answer_turn_route is not configured"},
    answer_turn_route_invalid: {503, "answer_turn_route does not name a priced route"},
    answer_turn_unpriced: {503, "answer_turn_route has no price-table rate"},
    answer_turn_provider_unavailable: {503, "The answer-turn provider has no usable credentials"}
  }

  defp error(conn, reason) do
    {status, message} = Map.get(@errors, reason, {503, "Answer-turn state or provider is unavailable"})
    code = if Map.has_key?(@errors, reason), do: reason, else: :answer_turn_unavailable
    conn |> put_status(status) |> respond(%{error: %{code: code, message: message}})
  end
end
