defmodule Aiur.Opencode.TokenRegistryTest do
  use Aiur.TestSupport, async: false

  alias Aiur.Opencode.TokenRegistry
  alias Aiur.Project.Context

  @tag :tmp_dir
  test "one project's token cannot authorize or grant a ticket in another project", %{tmp_dir: root} do
    a = Aiur.TwoProjectsCase.project("O/A", root)
    b = Aiur.TwoProjectsCase.project("O/B", root)
    token_a = "project-a-#{System.unique_integer([:positive])}"
    token_b = "project-b-#{System.unique_integer([:positive])}"
    on_exit(fn -> Enum.each([token_a, token_b], &TokenRegistry.delete/1) end)

    Context.with_project(a, fn ->
      assert :ok = TokenRegistry.put(token_a, 97, 1, ["12"])
      assert TokenRegistry.valid?(token_a, "12")
      assert :ok = TokenRegistry.allow_identifier(token_a, "13")
      assert TokenRegistry.valid?(token_a, "13")
    end)

    Context.with_project(b, fn ->
      assert :ok = TokenRegistry.put(token_b, 97, 1, ["12"])
      assert TokenRegistry.valid?(token_b, "12")
      refute TokenRegistry.valid?(token_a, "12")
      assert {:error, :unknown_token} = TokenRegistry.allow_identifier(token_a, "14")
      assert :ok = TokenRegistry.delete_stale(97, 2)
      refute TokenRegistry.valid?(token_b)
    end)

    assert TokenRegistry.valid?(token_a)
    refute TokenRegistry.valid?(token_a, "12")
  end

  test "validates tokens by presence alone" do
    refute TokenRegistry.valid?("token-a")

    assert :ok = TokenRegistry.put("token-a", 1, 1, [])
    assert TokenRegistry.valid?("token-a")
    refute TokenRegistry.valid?("token-b")

    assert :ok = TokenRegistry.delete("token-a")
    refute TokenRegistry.valid?("token-a")
  end

  test "delete_stale removes only entries with older generation for the given slot" do
    # slot 1 gens 1 + 2; slot 2 gen 1
    TokenRegistry.put("slot1-old", 1, 1, [])
    TokenRegistry.put("slot1-new", 1, 2, [])
    TokenRegistry.put("slot2-only", 2, 1, [])

    # Sweep slot 1 anything older than gen 2 — only slot1-old should go.
    assert :ok = TokenRegistry.delete_stale(1, 2)

    refute TokenRegistry.valid?("slot1-old")
    assert TokenRegistry.valid?("slot1-new")
    assert TokenRegistry.valid?("slot2-only")

    # Cleanup
    TokenRegistry.delete("slot1-new")
    TokenRegistry.delete("slot2-only")
  end

  test "overlap window: both old and new tokens validate until delete_stale runs" do
    # Simulates the strict overlap order during a slot serve restart.
    TokenRegistry.put("old-token", 1, 1, ["ticket-a"])
    # ... slot bumps generation, registers new before tearing down old ...
    TokenRegistry.put("new-token", 1, 2, ["ticket-a", "ticket-b"])

    assert TokenRegistry.valid?("old-token")
    assert TokenRegistry.valid?("new-token")
    assert TokenRegistry.valid?("old-token", "ticket-a")
    refute TokenRegistry.valid?("old-token", "ticket-b")
    assert TokenRegistry.valid?("new-token", "ticket-b")
    assert {:ok, 1} = TokenRegistry.lookup_slot("new-token")

    # ... new attach reports ready; slot sweeps stale ...
    TokenRegistry.delete_stale(1, 2)

    refute TokenRegistry.valid?("old-token")
    refute TokenRegistry.valid?("old-token", "ticket-a")
    assert TokenRegistry.valid?("new-token")

    TokenRegistry.delete("new-token")
  end

  test "rapid put/delete/put on the same token (restart simulation) ends valid" do
    TokenRegistry.put("recycled", 1, 1, [])
    TokenRegistry.delete("recycled")
    refute TokenRegistry.valid?("recycled")

    TokenRegistry.put("recycled", 1, 2, [])
    assert TokenRegistry.valid?("recycled")

    TokenRegistry.delete("recycled")
  end
end
