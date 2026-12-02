defmodule Aiur.Application.WorkflowRequest do
  @moduledoc false

  alias Aiur.Config.Paths
  alias Aiur.Conversation.History
  alias Aiur.Project.Context
  alias VoiceConverse.TranscriptStore

  @spec time(String.t(), pos_integer()) :: {:ok, String.t() | nil} | {:error, term()}
  def time("vc_" <> _ = id, pos), do: Context.without(fn -> voice_time(id, pos) end)

  def time(id, pos) do
    case History.list_entries(id, around: pos, limit: 1, principal: :internal) do
      {:ok, %{entries: [%{pos: ^pos, kind: "operator_message", role: role, body: body, occurred_at: at}]}}
      when role in ["operator", "executor_operator"] and is_binary(body) and body != "" and is_binary(at) ->
        {:ok, if(match?({:ok, _, _}, DateTime.from_iso8601(at)), do: at)}

      {:ok, _} ->
        {:ok, nil}

      {:error, :not_found} ->
        {:ok, nil}

      {:error, _} = error ->
        error
    end
  end

  defp voice_time(id, pos) do
    with {:ok, root} <- Paths.voice_conversation_state_dir(),
         {:ok, records, _} <- TranscriptStore.read(root, id),
         %{"type" => "user_turn", "text" => text, "at" => at} when is_binary(text) and text != "" and is_binary(at) <- Enum.at(records, pos - 1),
         {:ok, _, _} <- DateTime.from_iso8601(at) do
      {:ok, at}
    else
      {:error, :not_found} -> {:ok, nil}
      {:error, reason} when reason in [:enoent, :invalid_format] -> {:ok, nil}
      {:error, _} = error -> error
      _other -> {:ok, nil}
    end
  end
end
