defmodule Aiur.AgentTools.ReviewThreadScopeTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentTools.ReviewThreadScope

  test "returns the linked open PR number" do
    fetcher = fn "ticket-1" -> {:ok, %{"number" => 42}} end

    assert ReviewThreadScope.pull_request_number(%{identifier: "ticket-1"}, fetcher) == 42
  end

  test "fails closed when the issue has no open PR or lookup fails" do
    assert ReviewThreadScope.pull_request_number(%{identifier: "ticket-1"}, fn _ -> {:ok, nil} end) == nil
    assert ReviewThreadScope.pull_request_number(%{identifier: "ticket-1"}, fn _ -> {:error, :unavailable} end) == nil
    assert ReviewThreadScope.pull_request_number(%{}, fn _ -> flunk("lookup without an issue") end) == nil
  end
end
