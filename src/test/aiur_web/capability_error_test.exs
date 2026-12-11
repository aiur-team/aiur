defmodule AiurWeb.CapabilityErrorTest do
  use ExUnit.Case, async: false
  import Plug.Test

  test "degraded dependency returns 409 with the typed envelope and current identity" do
    # The live Monitor can bump the revision at any moment, so bracket the render
    # with reads before and after it rather than comparing to a later read (#6345).
    first = Aiur.Capabilities.report([]).revision
    response = AiurWeb.CapabilityError.render(conn(:post, "/write"), %{id: "commands.answer", state: :degraded, reason: :dependency_unavailable, depends_on: ["orchestration"]})
    last = Aiur.Capabilities.report([]).revision
    assert response.status == 409

    {revision, body} = Map.pop(Jason.decode!(response.resp_body), "revision")
    assert revision in first..last

    assert body == %{
             "error" => "capability_unavailable",
             "capability" => "commands.answer",
             "state" => "degraded",
             "reason" => "dependency_unavailable",
             "depends_on" => ["orchestration"],
             "boot_id" => Aiur.Boot.run_id()
           }
  end

  test "not_running returns 503 and preserves the cause with null dependencies" do
    response = AiurWeb.CapabilityError.render(conn(:post, "/write"), %{id: "orchestration", state: :unavailable, reason: :not_running})
    assert response.status == 503
    body = Jason.decode!(response.resp_body)
    assert body["reason"] == "not_running"
    assert body["state"] == "unavailable"
    assert body["depends_on"] == nil
  end
end
