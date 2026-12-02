defmodule AiurWeb.TicketDetailApiControllerTest do
  use ExUnit.Case, async: true

  import Plug.Test

  alias AiurWeb.{TicketDetailApiController, TicketDetailMediaAuth}

  @moduletag :tmp_dir
  @secret String.duplicate("s", 64)
  @merge_sha "0123456789abcdef0123456789abcdef01234567"
  @png <<137, 80, 78, 71, 13, 10, 26, 10>>
  @relayed_answer %{"selected_option_id" => "B", "operator_quote" => "trailers should always be horizontal", "relayed_by" => "nuc-ogm-executor", "accepted_at" => "2026-11-30T11:30:00Z"}

  describe "acceptance 1: a ticket whose round PR merged" do
    test "returns the merged PR, the relayed creator verdict and media that loads cross-origin", %{tmp_dir: tmp} do
      workspace = Path.join(tmp, "644")
      File.mkdir_p!(Path.join(workspace, "assets/review"))
      File.write!(Path.join(workspace, "assets/review/shot.png"), @png)

      detail = show(merged_round(workspace), workspace: fn "644" -> workspace end)

      assert detail["pr"]["state"] == "merged"
      assert detail["pr"]["merge_commit_sha"] == @merge_sha
      assert detail["summary"]["text"] =~ "Round 2 trailer is merged"
      assert detail["summary"]["source"] == ["workpad", "pr"]
      refute detail["summary"]["text"] =~ "mix test"
      assert [%{"n" => 1, "branch" => "aiur/644-r2", "state" => "merged"}] = detail["rounds"]
      assert detail["status"] == "human_review"

      verdict = Enum.find(detail["timeline"], &(&1["kind"] == "creator_verdict"))
      assert verdict["label"] == "Needs changes"
      assert verdict["detail"]["quote"] == "trailers should always be horizontal"
      assert verdict["detail"]["relayed_by"] == "nuc-ogm-executor"

      image = Enum.find(detail["media"], &(&1["path"] == "assets/review/shot.png"))
      assert %{"kind" => "image", "mime" => "image/png", "source" => "workpad", "bytes" => 8} = image

      served = serve(image["url"], workspace: fn "644" -> workspace end)
      assert served.status == 200
      assert served.resp_body == @png
      assert Plug.Conn.get_resp_header(served, "content-type") == ["image/png"]
      assert Plug.Conn.get_resp_header(served, "cross-origin-resource-policy") == ["cross-origin"]
    end

    test "never reads transcript text: live activity is the progress status", %{tmp_dir: tmp} do
      facts = tmp |> merged_round() |> Map.put("live", %{"running" => true, "backend" => "claude", "last_activity_at" => "2026-11-30T12:00:00Z", "last_message" => "SECRET transcript"})
      detail = show(facts)
      assert detail["live"] == %{"running" => true, "backend" => "claude", "last_activity_at" => "2026-11-30T12:00:00Z", "activity" => "Capturing the 16:9 cut"}
      refute Jason.encode!(detail) =~ "SECRET"
    end
  end

  describe "acceptance 2: a closed ticket with no workspace" do
    test "returns summary, rounds, merge, verdict and media at the merge commit" do
      blob = fn @merge_sha, "assets/review/shot.png" -> {:ok, @png} end
      detail = show(closed_without_workspace(), blob: blob)

      assert detail["state"] == "closed"
      assert detail["status"] == "done"
      assert detail["summary"]["text"] =~ "waits on the creator's verdict"
      assert [%{"pr_number" => 666, "state" => "merged"}] = detail["rounds"]
      assert Enum.any?(detail["timeline"], &(&1["kind"] == "pr_merged" and &1["detail"]["sha"] == @merge_sha))
      assert Enum.any?(detail["timeline"], &(&1["kind"] == "creator_verdict"))

      paths = detail["media"] |> Enum.map(& &1["path"]) |> Enum.sort()
      assert paths == ["assets/review/shot.png", "assets/review/trailer.mp4"]
      shot = Enum.find(detail["media"], &(&1["path"] == "assets/review/shot.png"))
      served = serve(shot["url"], blob: blob)
      assert {served.status, served.resp_body} == {200, @png}
    end
  end

  describe "acceptance 4: signatures and containment" do
    test "a bad or expired media signature returns 403" do
      [item | _] = show(closed_without_workspace(), [])["media"]
      assert serve(String.replace(item["url"], ~r/sig=.*/, "sig=bad"), []).status == 403
      assert serve(item["url"], [], DateTime.add(DateTime.utc_now(), 3_601, :second)).status == 403
    end

    test "paths outside the workspace are never listed or served", %{tmp_dir: tmp} do
      workspace = Path.join(tmp, "ws")
      File.mkdir_p!(workspace)
      File.write!(Path.join(tmp, "outside.png"), @png)
      File.ln_s!(Path.join(tmp, "outside.png"), Path.join(workspace, "link.png"))
      workpad = "## Agent Workpad\n\n- Evidence: ../outside.png #{Path.join(tmp, "outside.png")} link.png\n"
      facts = tmp |> merged_round() |> Map.merge(%{"workspace" => workspace, "workpad" => workpad, "merges" => []})

      assert show(facts)["media"] == []

      claim = %{"k" => "w", "p" => "link.png"}
      conn = Plug.Conn.put_private(conn(:get, "/"), :ticket_detail_seams, workspace: fn _id -> workspace end)
      conn = %{conn | assigns: %{ticket_media_claim: claim}}
      assert TicketDetailApiController.media(conn, %{"identifier" => "644"}).status == 404
    end
  end

  describe "acceptance 3: the stream" do
    test "a running ticket's live block and version update within 5 s of new activity", %{tmp_dir: tmp} do
      {:ok, state} = Agent.start_link(fn -> "2026-11-30T12:00:00Z" end)
      facts = fn "644" -> {:ok, tmp |> merged_round() |> Map.put("live", %{"running" => true, "backend" => "claude", "last_activity_at" => Agent.get(state, & &1)}), nil} end
      initial = base_conn(facts: facts) |> TicketDetailApiController.show(%{"identifier" => "644"}) |> json()

      stream = Task.async(fn -> TicketDetailApiController.stream(base_conn(facts: facts, max_events: 1), %{"identifier" => "644"}) end)
      await_subscribed(stream.pid)
      Agent.update(state, fn _ -> "2026-11-30T12:00:07Z" end)
      started = System.monotonic_time(:millisecond)
      notify_until_done(stream)

      response = Task.await(stream, 6_000)
      assert System.monotonic_time(:millisecond) - started < 5_000
      [_, data] = Regex.run(~r/event: detail.changed\ndata: (.*)\n/, response.resp_body)
      version = Jason.decode!(data)["version"]
      assert version != initial["version"]
      assert json(TicketDetailApiController.show(base_conn(facts: facts), %{"identifier" => "644"}))["version"] == version
    end

    test "an unrelated ticket's status change makes no fetch", %{tmp_dir: tmp} do
      {:ok, calls} = Agent.start_link(fn -> 0 end)
      facts = fn "644" -> Agent.update(calls, &(&1 + 1)) && {:ok, merged_round(tmp), nil} end
      stream = Task.async(fn -> TicketDetailApiController.stream(base_conn(facts: facts, max_events: 1), %{"identifier" => "644"}) end)
      await_subscribed(stream.pid)

      for _ <- 1..5, do: Phoenix.PubSub.broadcast(Aiur.PubSub, Aiur.AgentEvents.status_topic(), {:status_changed, %{identifier: "999", status: :running}})
      Process.sleep(1_500)
      assert Agent.get(calls, & &1) == 1
      Task.shutdown(stream, :brutal_kill)
    end
  end

  test "the grant endpoint mints an explicit ticket scope" do
    conn = conn(:post, "/api/v1/tickets/grants") |> Plug.Conn.put_private(:command_scope_secret, @secret)
    response = TicketDetailApiController.mint_grant(conn, %{"subject" => "host-user", "scope" => %{"tickets" => ["644"]}, "ttl_s" => 300})
    assert response.status == 201
    assert "tdg1." <> _ = Jason.decode!(response.resp_body)["token"]
    assert TicketDetailApiController.mint_grant(conn, %{"subject" => "h", "scope" => %{"tickets" => ["x"]}}).status == 422
  end

  # Activity arrives as agent-topic broadcasts; the stream only uses them as a trigger.
  defp notify_until_done(task) do
    if Process.alive?(task.pid) do
      Phoenix.PubSub.broadcast(Aiur.PubSub, Aiur.AgentEvents.agent_topic("644"), {:turn_event, "644", :turn_completed, %{}})
      Process.sleep(100)
      notify_until_done(task)
    end
  end

  defp await_subscribed(pid) do
    # The status topic is subscribed after the agent topic.
    unless pid in Enum.map(Registry.lookup(Aiur.PubSub, Aiur.AgentEvents.status_topic()), &elem(&1, 0)) do
      Process.sleep(20)
      await_subscribed(pid)
    end
  end

  defp show(facts, extra \\ []) do
    extra |> Keyword.put(:facts, fn "644" -> {:ok, facts, nil} end) |> base_conn() |> TicketDetailApiController.show(%{"identifier" => "644"}) |> json()
  end

  defp base_conn(seams) do
    conn(:get, "/api/v1/tickets/644/detail")
    |> Plug.Conn.put_private(:command_scope_secret, @secret)
    |> Plug.Conn.put_private(:ticket_detail_seams, seams)
  end

  defp json(conn), do: Jason.decode!(conn.resp_body)

  defp serve(url, seams, now \\ DateTime.utc_now()) do
    %URI{path: path, query: query} = URI.parse(url)
    ["", "api", "v1", "tickets", identifier, "media", media_id] = String.split(path, "/")

    conn(:get, path <> "?" <> query)
    |> Plug.Conn.put_req_header("origin", "https://host.example")
    |> Plug.Conn.fetch_query_params()
    |> then(&%{&1 | params: Map.merge(&1.query_params, %{"identifier" => identifier, "media_id" => media_id})})
    |> Plug.Conn.put_private(:command_scope_secret, @secret)
    |> Plug.Conn.put_private(:ticket_detail_now, now)
    |> Plug.Conn.put_private(:ticket_detail_seams, seams)
    |> TicketDetailMediaAuth.call([])
    |> then(&if(&1.halted, do: &1, else: TicketDetailApiController.media(&1, &1.params)))
  end

  defp merged_round(workspace) do
    %{
      "identifier" => "644",
      "title" => "Round 2 trailer",
      "url" => "https://github.com/owner/repo/issues/644",
      "state" => "open",
      "labels" => ["agent:human-review"],
      "history" => %{"entries" => [%{"at" => "2026-11-30T09:00:00Z", "kind" => "agent_lifecycle", "label" => "Agent started"}], "status_label" => "Capturing the 16:9 cut"},
      "current_pr" => nil,
      "pr_body" => "Closes #644\n\n## TL;DR\nThe horizontal trailer cut is in.\n\n## Local tests\n- `mix test` -> pass\n",
      "merges" => [
        %{"number" => 666, "head_ref" => "aiur/644-r2", "merged_at" => "2026-11-30T11:00:00Z", "merge_commit_sha" => @merge_sha, "changed_paths" => ["assets/review/trailer.mp4", "lib/game.ex"]}
      ],
      "commands" => [%{"decision_id" => "dec_6fc549f3e798d82f", "state" => "rejected", "question" => "Is the trailer ready?", "answer" => @relayed_answer}],
      "workpad" => "## Agent Workpad\n\n### Round 2\nRound 2 trailer is merged and waits on the creator's verdict.\n\n- Evidence: `assets/review/shot.png`\n",
      "workspace" => workspace,
      "live" => %{"running" => false}
    }
  end

  defp closed_without_workspace, do: nil |> merged_round() |> Map.merge(%{"state" => "closed", "labels" => []})
end
