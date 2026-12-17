defmodule AiurWeb.AnswerTurns.View do
  @moduledoc "Builds stored answer turns and their public JSON shapes."

  @base "/api/v1/answer-turns"

  @spec new_turn(map(), map(), map(), integer()) :: map()
  def new_turn(request, fence, provider, now) do
    budget = %{
      "reservation_id" => request.reservation_id,
      "currency" => "USD",
      "cap_amount" => request.amount,
      "max_output_tokens" => fence["max_output_tokens"],
      "worst_case_amount" => fence["worst_case_amount"],
      "prices" => provider.prices,
      "state" => "reserved",
      "spent_amount" => nil,
      "coverage" => nil,
      "settled_at_ms" => nil
    }

    %{
      "request_id" => request.request_id,
      "fingerprint" => request.fingerprint,
      "message" => request.message,
      "status" => "pending",
      "created_at_ms" => now,
      "completed_at_ms" => nil,
      "reply" => nil,
      "error" => nil,
      "budget" => budget
    }
  end

  @spec turn(String.t(), map()) :: map()
  def turn(ref, turn) do
    turn
    |> Map.take(~w(request_id message status reply error created_at_ms completed_at_ms))
    |> Map.merge(%{"thread_ref" => ref, "thread_url" => "#{@base}/threads/#{ref}", "reservation" => receipt(ref, turn)})
  end

  @spec receipt(String.t(), map()) :: map()
  def receipt(ref, %{"budget" => budget} = turn) do
    budget
    |> Map.delete("prices")
    |> Map.merge(%{"thread_ref" => ref, "request_id" => turn["request_id"], "receipt_url" => "#{@base}/reservations/#{budget["reservation_id"]}"})
  end
end
