defmodule AiurWeb.AnswerTurns.Request do
  @moduledoc "Validates one answer-turn request and fingerprints its payload for idempotent retries."

  alias Aiur.Orchestrator.SpendCap.Record

  @id ~r/\A[A-Za-z0-9._:-]{1,128}\z/
  @max_text_bytes 32_000

  @type t :: %{request_id: String.t(), message: map(), reservation_id: String.t(), amount: String.t(), fingerprint: String.t()}

  @spec max_text_bytes() :: pos_integer()
  def max_text_bytes, do: @max_text_bytes

  @spec id(term(), atom()) :: {:ok, String.t()} | {:error, atom()}
  def id(value, error) when is_binary(value), do: if(Regex.match?(@id, value), do: {:ok, value}, else: {:error, error})
  def id(_value, error), do: {:error, error}

  @spec parse(map()) :: {:ok, t()} | {:error, atom()}
  def parse(params) do
    with {:ok, request_id} <- id(params["request_id"], :invalid_request_id),
         {:ok, message} <- message(params),
         {:ok, reservation_id, amount} <- budget(params["budget"]) do
      fingerprint = :crypto.hash(:sha256, Jason.encode!([message["message_id"], message["sent_at"], message["text"], reservation_id, amount]))
      {:ok, %{request_id: request_id, message: message, reservation_id: reservation_id, amount: amount, fingerprint: Base.encode16(fingerprint, case: :lower)}}
    end
  end

  defp message(%{"message_id" => message_id, "sent_at" => sent_at, "text" => text}) do
    with {:ok, message_id} <- id(message_id, :invalid_message),
         true <- is_binary(sent_at) and match?({:ok, _at, _offset}, DateTime.from_iso8601(sent_at)),
         true <- is_binary(text) and String.valid?(text) and byte_size(text) in 1..@max_text_bytes do
      {:ok, %{"message_id" => message_id, "sent_at" => sent_at, "text" => text}}
    else
      _invalid -> {:error, :invalid_message}
    end
  end

  defp message(_params), do: {:error, :invalid_message}

  # The amount uses the ticket spend-cap grammar: a positive USD decimal with up to six places.
  defp budget(%{"reservation_id" => reservation_id, "amount" => amount, "currency" => "USD"}) do
    with {:ok, reservation_id} <- id(reservation_id, :invalid_budget),
         {:ok, cap} <- Record.amount(amount),
         :gt <- Decimal.compare(cap, 0) do
      {:ok, reservation_id, amount}
    else
      _invalid -> {:error, :invalid_budget}
    end
  end

  defp budget(nil), do: {:error, :budget_required}
  defp budget(_budget), do: {:error, :invalid_budget}
end
