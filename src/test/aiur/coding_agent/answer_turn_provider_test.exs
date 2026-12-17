defmodule Aiur.CodingAgent.AnswerTurnProviderTest do
  use ExUnit.Case, async: true

  alias Aiur.CodingAgent.AnswerTurnProvider, as: Provider

  defp credentials, do: [backend_config: %{}, api_key_fetcher: fn _name -> "test-key" end]

  test "a windowed model is fenced at its highest current rate" do
    assert {:ok, %{model: "deepseek-v4-pro", prices: prices, complete: complete}} =
             Provider.resolve(route: "deepseek:deepseek-v4-pro", credential_opts: credentials())

    # DeepSeek V4 Pro bills 1.32/3.96 at peak and 0.66/1.98 off-peak per million tokens.
    assert prices == %{"input" => "1.32", "output" => "3.96", "token_unit" => 1_000_000}
    assert is_function(complete, 2)
  end

  test "an unpriced model or a missing credential leaves answer turns unavailable" do
    assert Provider.resolve(route: "deepseek:not-a-priced-model", credential_opts: credentials()) == {:error, :answer_turn_unpriced}
    assert Provider.resolve(route: "deepseek:deepseek-v4-pro", credential_opts: [backend_config: %{}, api_key_fetcher: fn _ -> nil end]) == {:error, :answer_turn_provider_unavailable}
    assert Provider.resolve(route: nil) == {:error, :answer_turn_route_unset}
  end
end
