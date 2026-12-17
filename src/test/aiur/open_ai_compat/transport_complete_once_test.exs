defmodule Aiur.OpenAICompat.TransportCompleteOnceTest do
  use ExUnit.Case, async: true

  alias Aiur.OpenAICompat.Transport

  defp config(request_fun) do
    %{
      backend: :openrouter,
      base_url: "https://openrouter.ai/api/v1",
      api_key: "secret",
      model: "deepseek/deepseek-v4-flash",
      transport: :chat_completions,
      quirks: %{local_concurrency_limit: false},
      request_fun: request_fun
    }
  end

  test "a fenced answer request sends the exact cap, no tools, and never retries a capped completion" do
    parent = self()

    recorder = fn request ->
      send(parent, {:request, request.json})
      {:ok, %{status: 200, headers: %{}, body: %{"choices" => [%{"finish_reason" => "length", "message" => %{"content" => "Partial"}}], "usage" => %{"prompt_tokens" => 9}}}}
    end

    assert {:ok, %{text: "Partial", finish_reason: "length", usage: %{"prompt_tokens" => 9}}} =
             Transport.complete_once(config(recorder), [%{"role" => "user", "content" => "Hi"}], 321)

    assert_received {:request, json}
    assert json["max_tokens"] == 321
    refute Map.has_key?(json, "tools")
    refute Map.has_key?(json, "tool_choice")
    refute_received {:request, _retry}
  end

  test "a provider refusal is returned without a second request" do
    parent = self()

    refusal = fn _request ->
      send(parent, :request)
      {:ok, %{status: 402, headers: %{}, body: %{"error" => %{"message" => "requires more credits, or fewer max_tokens"}}}}
    end

    assert {:error, {:http_error, 402, _detail}} = Transport.complete_once(config(refusal), [], 100)
    assert_received :request
    refute_received :request
  end
end
