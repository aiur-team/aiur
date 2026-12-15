defmodule Aiur.Opencode.ChatCompletions.TurnStreamTest do
  use ExUnit.Case, async: false

  import Plug.Test

  alias Aiur.AgentRunner.TurnLoop
  alias Aiur.Codex.Transcript
  alias Aiur.Opencode.ActiveTurns
  alias Aiur.Opencode.ChatCompletions.TurnStream

  describe "stream/3" do
    test "phantom turn (no ActiveTurns entry) closes with finish_reason stop" do
      identifier = "phantom-#{System.unique_integer()}"

      # No ActiveTurns.put → lookup returns :not_found → finalize_stream(:done) → "stop"
      result = TurnStream.stream(conn(:post, "/"), identifier, "phantom-abc")

      assert result.status == 200
      assert result.resp_body =~ ~s("finish_reason":"stop")
    end

    test "late close ({:closed, reason}) renders the reason content then closes with stop" do
      identifier = "late-#{System.unique_integer()}"
      turn_id = "late-turn-#{System.unique_integer()}"

      :ok = ActiveTurns.put(identifier, turn_id)
      :ok = ActiveTurns.mark_closed(identifier, turn_id, {:failed, :boom})

      result = TurnStream.stream(conn(:post, "/"), identifier, turn_id)

      assert result.status == 200
      # finalize_stream({:failed, reason}) chunks the inspect(reason) before "stop"
      assert result.resp_body =~ "boom"
      assert result.resp_body =~ ~s("finish_reason":"stop")
    end

    test "future guard: structured startup and port-exit reasons format safely in the turn stream" do
      for {reason, expected} <- [
            {{:response_timeout, %{method: "thread/start", elapsed_ms: 1_234, stderr: "waiting"}}, ["response_timeout", "thread/start", "1234", "waiting"]},
            {{:port_exit, 23}, ["port_exit", "23"]}
          ] do
        identifier = "reason-#{System.unique_integer()}"
        turn_id = "turn-#{System.unique_integer()}"
        :ok = ActiveTurns.put(identifier, turn_id)
        :ok = ActiveTurns.mark_closed(identifier, turn_id, {:failed, reason})

        result = TurnStream.stream(conn(:post, "/"), identifier, turn_id)
        content = streamed_content(result.resp_body)
        assert result.status == 200
        for text <- expected, do: assert(content =~ text)
        assert result.resp_body =~ ~s("finish_reason":"stop")
      end
    end

    test "a correlated operator pause renders resume guidance without claiming an approval" do
      identifier = "paused-#{System.unique_integer()}"
      turn_id = "paused-turn-#{System.unique_integer()}"
      result = {:paused, %{control: %{request_id: 77, generation: 4}}}
      reason = TurnLoop.turn_done_reason(result)

      assert reason == :paused
      :ok = ActiveTurns.put(identifier, turn_id)
      :ok = ActiveTurns.mark_closed(identifier, turn_id, reason)
      response = TurnStream.stream(conn(:post, "/"), identifier, turn_id)

      assert response.resp_body =~ "Agent is paused. Resume the agent to continue."
      refute response.resp_body =~ "approval"
      assert response.resp_body =~ ~s("finish_reason":"stop")
    end

    test "an :input_required late close renders the approval notice" do
      identifier = "await-#{System.unique_integer()}"
      turn_id = "await-turn-#{System.unique_integer()}"

      :ok = ActiveTurns.put(identifier, turn_id)
      :ok = ActiveTurns.mark_closed(identifier, turn_id, :input_required)

      result = TurnStream.stream(conn(:post, "/"), identifier, turn_id)

      assert result.status == 200
      # finalize_stream(:input_required) chunks the awaiting-approval notice.
      assert result.resp_body =~ "awaiting approval"
    end

    # #2857: Codex streams deltas and then the full completed text for the
    # same message id; the chat pane must receive the sentence once.
    test "a streamed Codex message and its completed snapshot render once" do
      identifier = "dedupe-#{System.unique_integer()}"
      turn_id = "dedupe-turn-#{System.unique_integer()}"
      :ok = ActiveTurns.put(identifier, turn_id)

      for delta <- ["accept", "ance", " received"] do
        send(self(), {:transcript_event, codex_event("item/agentMessage/delta", %{"itemId" => "msg_1", "delta" => delta})})
      end

      completed = %{"item" => %{"type" => "agentMessage", "id" => "msg_1", "text" => "acceptance received"}}
      send(self(), {:transcript_event, codex_event("item/completed", completed)})
      send(self(), {:aiur_turn_done, identifier, turn_id, :done})

      response = TurnStream.stream(conn(:post, "/"), identifier, turn_id)

      assert streamed_content(response.resp_body) == "acceptance received"
    end
  end

  defp codex_event(method, params) do
    {:ok, event} = Transcript.extract(%{payload: %{"method" => method, "params" => params}}, "turn-1")
    event
  end

  defp streamed_content(body) do
    body
    |> String.split("\n")
    |> Enum.flat_map(fn
      "data: {" <> _ = line -> [Jason.decode!(String.trim_leading(line, "data: "))]
      _other -> []
    end)
    |> Enum.map_join(fn chunk -> get_in(chunk, ["choices", Access.at(0), "delta", "content"]) || "" end)
  end
end
