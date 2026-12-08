defmodule Aiur.Ownership.LabelHoldTest do
  use ExUnit.Case, async: true

  import ExUnit.CaptureIO

  alias Aiur.Ownership.{CLI, LabelHold, LeaseGate}

  @pc %{gateway_id: String.duplicate("a", 26), gateway_label: "PC", daemon_key: "pc"}

  defp issue(labels), do: %Aiur.Issue{id: "12", identifier: "12", title: "t", state: "rework", labels: labels}

  defp legacy, do: &LeaseGate.legacy_owner(&1, "agent", MapSet.new(~w(todo in-progress rework)), MapSet.new(~w(done)))

  defp fetch(labels, extra \\ []) do
    opts = [ownership_enabled: true, legacy_owner_fun: legacy(), fetch_fun: fn ["12"] -> {:ok, [issue(labels)]} end]
    LabelHold.fetch("12", @pc, Keyword.merge(opts, extra))
  end

  test "names the same label holds the dispatch gate applies to an unowned ticket" do
    assert fetch(["agent:rework", "nuc:in-progress"]) == {:ok, {:legacy_label, "nuc:in-progress"}}
    assert fetch(["agent:rework", "gateway:nuc"]) == {:ok, {:label_hint, "nuc"}}
    assert fetch(["gateway:nuc"]) == {:ok, {:assignment_request, ["nuc"]}}
    assert fetch(["agent:rework", "gateway:nuc", "gateway:pc"]) == {:ok, {:ambiguous, :label_disagrees}}
    assert fetch(["agent:rework", "human:todo", "gateway:pc"]) == {:ok, nil}
  end

  test "off mode and PR units read no labels; a failed read is unknown, never claimable" do
    unread = fn _ -> flunk("labels must not be read") end

    assert fetch([], ownership_enabled: false, fetch_fun: unread) == {:ok, nil}
    assert LabelHold.fetch("pr-12", @pc, ownership_enabled: true, fetch_fun: unread) == {:ok, nil}
    assert fetch([], fetch_fun: fn _ -> {:error, :timeout} end) == {:unknown, :timeout}
    assert fetch([], fetch_fun: fn _ -> {:ok, []} end) == {:unknown, :ticket_not_found}
    assert LabelHold.fetch("12", %{@pc | gateway_id: nil}, ownership_enabled: true, fetch_fun: unread) == {:unknown, :no_gateway_identity}
    assert LabelHold.describe({:legacy_label, "unknown:unreadable-settings"}) == "unreadable settings (no owner record)"
  end

  describe "aiur ticket owner with no owner record" do
    defp owner(hold, extra \\ []) do
      opts = [ticket: "12", repo: "o/r", read_fun: fn _, _ -> {:ok, %{oid: nil, record: nil}} end, hold_fun: fn "12" -> hold end]
      capture_io(fn -> assert CLI.owner(Keyword.merge(opts, extra)) == 0 end)
    end

    test "shows the label the gate holds on" do
      out = owner({:ok, {:legacy_label, "nuc:in-progress"}})
      assert out =~ "#12 has no owner record"
      assert out =~ "dispatch held by label nuc:in-progress"

      assert %{"state" => "unowned", "label_hold" => "label nuc:in-progress" <> _} = Jason.decode!(owner({:ok, {:legacy_label, "nuc:in-progress"}}, json: true))
    end

    test "says nothing extra when claimable and says unknown when labels are unreadable" do
      assert owner({:ok, nil}) == "#12 has no owner record\n"
      assert owner({:unknown, :timeout}) =~ "label hold unknown"
    end
  end
end
