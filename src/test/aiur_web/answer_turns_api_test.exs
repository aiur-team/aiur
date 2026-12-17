defmodule AiurWeb.AnswerTurnsApiTest do
  use ExUnit.Case, async: false

  import Plug.Conn
  import Plug.Test

  alias Aiur.TestSupport.EndpointStubs

  @thread "/api/v1/answer-turns/threads/ogm:chat-1"
  @prices %{"input" => "1.00", "output" => "2.00", "token_unit" => 1_000_000}

  setup do
    Aiur.TestSupport.start_owned_endpoint!()
    dir = Aiur.TestSupport.tmp_root!("answer-turns")
    previous = Application.get_env(:aiur, :client_tokens_path)
    Application.put_env(:aiur, :client_tokens_path, Path.join(dir, "tokens.json"))

    on_exit(fn ->
      if previous, do: Application.put_env(:aiur, :client_tokens_path, previous), else: Application.delete_env(:aiur, :client_tokens_path)
      Aiur.TestCleanup.rm_rf!(dir)
    end)

    supervisor = start_supervised!(Task.Supervisor)
    {:ok, token} = Aiur.ClientTokens.create("ogm-host", "write")
    {:ok, other} = Aiur.ClientTokens.create("other-host", "write")
    EndpointStubs.put(answer_turn_opts: options(dir, supervisor, self(), :answer))

    %{token: token, other: other, dir: dir, supervisor: supervisor}
  end

  test "two questions in one private thread are answered in order and readable after reconnecting", %{token: token} do
    first = ask(token, "req-1", "msg-1", "What is a sprite?", "res-1")
    assert first.status == 200
    assert %{"status" => "answered", "message" => %{"message_id" => "msg-1", "sent_at" => "2026-12-17T10:00:00Z"}} = body(first)
    assert body(first)["reply"]["text"] == "answer to: What is a sprite?"
    assert_received {:provider_call, [%{"role" => "system"}, %{"content" => "What is a sprite?"}], _cap}

    second = ask(token, "req-2", "msg-2", "And a tile?", "res-2")
    assert body(second)["reply"]["text"] == "answer to: And a tile?"
    # The second turn carries the first exchange as history.
    assert_received {:provider_call, [_system, %{"content" => "What is a sprite?"}, %{"content" => "answer to: What is a sprite?"}, %{"content" => "And a tile?"}], _cap}

    reread = request(:get, @thread, token)
    assert reread.status == 200

    assert [{"msg-1", "What is a sprite?", "answer to: What is a sprite?"}, {"msg-2", "And a tile?", "answer to: And a tile?"}] =
             Enum.map(body(reread)["turns"], &{&1["message"]["message_id"], &1["message"]["text"], &1["reply"]["text"]})
  end

  test "a thread of long messages keeps admitting turns", %{token: token} do
    long = String.duplicate("a", 30_000)

    for n <- 1..5 do
      assert ask(token, "req-#{n}", "msg-#{n}", long, "res-#{n}", "1.00").status == 200
    end
  end

  test "a retry with the same request id returns the same reply after one provider charge", %{token: token} do
    first = ask(token, "req-1", "msg-1", "Hello?", "res-1")
    retry = ask(token, "req-1", "msg-1", "Hello?", "res-1")

    assert retry.status == 200
    assert body(retry) == body(first)
    assert_received {:provider_call, _messages, _cap}
    refute_received {:provider_call, _messages, _cap}
  end

  test "the ask call holds the request open until the provider answers within the deadline", %{token: token, dir: dir, supervisor: supervisor} do
    EndpointStubs.put(answer_turn_opts: options(dir, supervisor, self(), :block))

    waiting = Task.async(fn -> ask(token, "req-1", "msg-1", "Wait for me", "res-1") end)
    assert_receive {:provider_call, _messages, _cap, worker}, 5_000
    send(worker, :go)

    response = Task.await(waiting)
    assert response.status == 200
    assert body(response)["reply"]["text"] == "answer to: Wait for me"
  end

  test "a retry during a pending turn joins the same call instead of starting another", %{token: token, dir: dir, supervisor: supervisor} do
    EndpointStubs.put(answer_turn_opts: options(dir, supervisor, self(), :block) |> Keyword.put(:deadline_ms, 50))

    assert ask(token, "req-1", "msg-1", "Slow?", "res-1").status == 202
    assert_receive {:provider_call, _messages, _cap, worker}, 5_000
    assert ask(token, "req-1", "msg-1", "Slow?", "res-1").status == 202
    refute_received {:provider_call, _messages, _cap, _worker}

    send(worker, :go)
    EndpointStubs.put(answer_turn_opts: options(dir, supervisor, self(), :block))
    assert %{"status" => "answered", "reply" => %{"text" => "answer to: Slow?"}} = body(ask(token, "req-1", "msg-1", "Slow?", "res-1"))
  end

  test "a conflicting payload or another client's scope is refused", %{token: token, other: other} do
    ask(token, "req-1", "msg-1", "Original", "res-1")
    assert_received {:provider_call, _messages, _cap}

    assert error(ask(token, "req-1", "msg-1", "Changed", "res-1")) == {409, "request_conflict"}
    assert error(ask(other, "req-9", "msg-9", "Mine now?", "res-9")) == {404, "not_found"}
    assert error(request(:get, @thread, other)) == {404, "not_found"}
    assert error(request(:get, "/api/v1/answer-turns/reservations/res-1", other)) == {404, "not_found"}
    refute_received {:provider_call, _messages, _cap}
  end

  test "a missing or exhausted budget fails before provider work", %{token: token} do
    missing = request(:post, @thread <> "/turns", token, Map.delete(payload("req-1", "msg-1", "Hi", "res-1"), "budget"))
    assert error(missing) == {402, "budget_required"}

    assert error(ask(token, "req-2", "msg-2", "Hi", "res-2", "0.0001")) == {402, "budget_exhausted"}
    refute_received {:provider_call, _messages, _cap}
    assert error(request(:get, "/api/v1/answer-turns/reservations/res-2", token)) == {404, "not_found"}
  end

  test "a settled reservation cannot start another turn and keeps its receipt", %{token: token} do
    ask(token, "req-1", "msg-1", "Hi", "res-1")
    assert_received {:provider_call, _messages, cap}

    receipt = body(request(:get, "/api/v1/answer-turns/reservations/res-1", token))
    assert %{"state" => "settled", "spent_amount" => "0.0002", "coverage" => "provider_reported", "cap_amount" => "0.01", "request_id" => "req-1"} = receipt
    assert receipt["max_output_tokens"] == cap

    assert error(ask(token, "req-2", "msg-2", "Again", "res-1")) == {409, "reservation_used"}
    refute_received {:provider_call, _messages, _cap}
  end

  test "a turn left pending across a restart settles as interrupted at its worst case", %{token: token, dir: dir, supervisor: supervisor} do
    EndpointStubs.put(answer_turn_opts: options(dir, supervisor, self(), :block) |> Keyword.put(:deadline_ms, 10))
    assert ask(token, "req-1", "msg-1", "Lost?", "res-1").status == 202
    assert_receive {:provider_call, _messages, _cap, _worker}, 5_000

    late = fn -> System.system_time(:millisecond) + 400_000 end
    EndpointStubs.put(answer_turn_opts: options(dir, supervisor, self(), :answer) |> Keyword.put(:clock, late))

    [turn] = body(request(:get, @thread, token))["turns"]
    assert %{"status" => "failed", "error" => "interrupted", "reservation" => %{"state" => "settled", "coverage" => "worst_case"}} = turn
    assert turn["reservation"]["spent_amount"] == turn["reservation"]["worst_case_amount"]
    assert ask(token, "req-2", "msg-2", "Next", "res-2").status == 200
  end

  test "availability is discoverable and reports an unset route", %{token: token, dir: dir, supervisor: supervisor} do
    assert %{"contract" => "aiur.answer_turn", "contract_version" => 1, "available" => true, "model" => "fake/model"} = body(request(:get, "/api/v1/answer-turns", token))

    EndpointStubs.put(answer_turn_opts: options(dir, supervisor, self(), :answer) |> Keyword.delete(:provider) |> Keyword.put(:route, nil))
    assert %{"available" => false, "reason" => "answer_turn_route_unset"} = body(request(:get, "/api/v1/answer-turns", token))
    assert error(ask(token, "req-1", "msg-1", "Hi", "res-1")) == {503, "answer_turn_route_unset"}
  end

  test "a proposal block becomes structured data beside the reply text", %{token: token, dir: dir, supervisor: supervisor} do
    EndpointStubs.put(answer_turn_opts: options(dir, supervisor, self(), :proposal))
    assert %{"reply" => %{"text" => "Here is a plan.", "proposal" => %{"kind" => "build", "title" => "Add tiles"}}} = body(ask(token, "req-1", "msg-1", "Plan it", "res-1"))
  end

  defp options(dir, supervisor, owner, mode) do
    [state_dir: {:ok, dir}, task_supervisor: supervisor, deadline_ms: 5_000, provider: fn -> {:ok, %{model: "fake/model", prices: @prices, complete: complete(owner, mode)}} end]
  end

  defp complete(owner, :block) do
    fn messages, cap ->
      send(owner, {:provider_call, messages, cap, self()})

      receive do
        :go -> reply(messages)
      end
    end
  end

  defp complete(_owner, :proposal),
    do: fn _messages, _cap -> {:ok, %{text: "Here is a plan.\n```aiur-proposal\n{\"kind\":\"build\",\"title\":\"Add tiles\"}\n```", usage: nil, model: "fake/model"}} end

  defp complete(owner, :answer) do
    fn messages, cap ->
      send(owner, {:provider_call, messages, cap})
      reply(messages)
    end
  end

  defp reply(messages), do: {:ok, %{text: "answer to: " <> List.last(messages)["content"], usage: %{"prompt_tokens" => 100, "completion_tokens" => 50}, model: "fake/model", finish_reason: "stop"}}

  defp ask(token, request_id, message_id, text, reservation_id, amount \\ "0.01") do
    request(:post, @thread <> "/turns", token, payload(request_id, message_id, text, reservation_id, amount))
  end

  defp payload(request_id, message_id, text, reservation_id, amount \\ "0.01") do
    budget = %{"reservation_id" => reservation_id, "amount" => amount, "currency" => "USD"}
    %{"request_id" => request_id, "message_id" => message_id, "sent_at" => "2026-12-17T10:00:00Z", "text" => text, "budget" => budget}
  end

  defp body(response), do: Jason.decode!(response.resp_body)
  defp error(response), do: {response.status, body(response)["error"]["code"]}

  defp request(method, path, token, data \\ %{}) do
    conn(method, path, Jason.encode!(data))
    |> put_req_header("content-type", "application/json")
    |> put_req_header("origin", "http://127.0.0.1")
    |> put_req_header("x-aiur-request", "1")
    |> put_req_header("authorization", "Bearer " <> token)
    |> AiurWeb.Endpoint.call(AiurWeb.Endpoint.init([]))
  end
end
