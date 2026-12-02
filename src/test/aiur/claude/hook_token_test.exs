defmodule Aiur.Claude.HookTokenTest do
  use ExUnit.Case, async: true

  alias Aiur.Claude.HookToken

  test "lifecycle credentials are bound to their issue identifier" do
    secret = String.duplicate("s", 64)
    token = HookToken.derive("issue-1", secret)

    assert HookToken.authorized?("issue-1", ["Bearer " <> token], secret)
    refute HookToken.authorized?("issue-2", ["Bearer " <> token], secret)
    refute HookToken.authorized?("issue-1", [], secret)
    refute HookToken.authorized?("issue-1", ["Bearer invalid"], secret)
  end
end
