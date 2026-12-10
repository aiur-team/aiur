defmodule AiurWeb.VoiceHistoryTest do
  use Aiur.TestSupport
  import Phoenix.ConnTest, except: [build_conn: 0]
  import Phoenix.LiveViewTest
  alias Aiur.TestSupport.EndpointStubs
  alias AiurWeb.Endpoint
  @endpoint Endpoint

  @id "vc_aaaaaaaaaaaaaaaaaaaaaa"
  @other "vc_bbbbbbbbbbbbbbbbbbbbbb"

  def build_conn do
    Phoenix.ConnTest.build_conn() |> Plug.Conn.put_req_header("authorization", "Basic " <> Base.encode64("operator:test-dashboard-secret"))
  end

  setup do
    config = Application.get_env(:aiur, Endpoint)
    previous_username = System.get_env("AIUR_DASHBOARD_USERNAME")
    previous_password = System.get_env("AIUR_DASHBOARD_PASSWORD")
    previous_state = Application.fetch_env(:aiur, :conversation_state_dir)
    System.put_env("AIUR_DASHBOARD_USERNAME", "operator")
    System.put_env("AIUR_DASHBOARD_PASSWORD", "test-dashboard-secret")

    Application.put_env(
      :aiur,
      Endpoint,
      EndpointStubs.scope(
        Keyword.merge(config || [],
          server: false,
          dashboard_auth_required: false,
          browser_basic_auth: true,
          basic_auth_username: nil,
          basic_auth_password: nil,
          secret_key_base: String.duplicate("s", 64)
        )
      )
    )

    Aiur.TestSupport.start_owned_endpoint!()
    state = Path.join(System.tmp_dir!(), "voice-history-#{System.unique_integer([:positive])}")
    Application.put_env(:aiur, :conversation_state_dir, state)

    on_exit(fn ->
      Application.put_env(:aiur, Endpoint, config)
      Aiur.TestSupport.restore_env("AIUR_DASHBOARD_USERNAME", previous_username)
      Aiur.TestSupport.restore_env("AIUR_DASHBOARD_PASSWORD", previous_password)

      case previous_state do
        {:ok, value} -> Application.put_env(:aiur, :conversation_state_dir, value)
        :error -> Application.delete_env(:aiur, :conversation_state_dir)
      end

      Aiur.TestCleanup.rm_rf!(state)
    end)

    %{root: Path.join(state, "voice")}
  end

  test "a 2,000-turn transcript loads in pages", %{root: root} do
    turns = for n <- 1..1999, do: %{"type" => "user_turn", "text" => "turn #{n}", "at" => "2026-12-10T10:00:01Z"}
    write!(root, @id, [started("executor") | turns])

    {:ok, view, _html} = live(build_conn(), "/voice/history/#{@id}")
    assert record_count(view) == 200

    pages =
      Enum.reduce_while(2..20, 1, fn page, _ ->
        if has_element?(view, "button", "Load more") do
          render_click(view, "load_more")
          {:cont, page}
        else
          {:halt, page - 1}
        end
      end)

    assert pages == 10
    assert record_count(view) == 2000
    assert render(view) =~ "turn 1999"
    refute has_element?(view, "button", "Load more")
  end

  test "store failure renders unavailable, not empty", %{root: root} do
    File.mkdir_p!(Path.dirname(root))
    # A file where the store directory belongs: every read fails with :enotdir.
    File.write!(root, "")

    {:ok, _view, html} = live(build_conn(), "/voice/history?target=executor")
    assert html =~ "Voice history unavailable"
    assert html =~ "enotdir"
    refute html =~ "No past sessions"
  end

  test "drafts show their final outcome", %{root: root} do
    write!(root, @id, [
      started("executor"),
      draft("vd_aaaaaaaaaaaaaaaaaaaaaa", "proposed", "Nudge the worker"),
      draft("vd_bbbbbbbbbbbbbbbbbbbbbb", "proposed", "Merge after CI"),
      draft("vd_aaaaaaaaaaaaaaaaaaaaaa", "delivered", "Nudge the worker"),
      draft("vd_bbbbbbbbbbbbbbbbbbbbbb", "stale", "Merge after CI")
    ])

    {:ok, view, _html} = live(build_conn(), "/voice/history/#{@id}")
    outcomes = Regex.scan(~r/data-draft-outcome="(\w+)"/, render(view), capture: :all_but_first) |> List.flatten()
    assert outcomes == ["delivered", "stale", "delivered", "stale"]
  end

  test "every record kind renders; context starts collapsed; an unknown kind shows its raw JSON line", %{root: root} do
    write!(root, @id, [
      started("executor"),
      %{"type" => "context", "source" => "status_card", "text" => "Fleet 6/9 running", "at" => "2026-12-10T10:00:02Z"},
      %{"type" => "assistant_turn", "text" => "It waits on rework.", "at" => "2026-12-10T10:00:03Z"},
      %{"type" => "tool_call", "name" => "get_status", "params" => %{"ticket" => "#1"}, "at" => "2026-12-10T10:00:04Z"},
      %{"type" => "tool_result", "name" => "get_status", "summary" => "in rework", "at" => "2026-12-10T10:00:05Z"},
      %{"type" => "side_query", "cost_usd" => 0.004, "at" => "2026-12-10T10:00:06Z"},
      %{"type" => "session_ended", "reason" => "daemon_restart", "at" => "2026-12-10T10:05:00Z"}
    ])

    {:ok, view, _html} = live(build_conn(), "/voice/history/#{@id}")
    html = render(view)
    assert has_element?(view, "details.voice-history__context:not([open])", "Fleet 6/9 running")
    assert html =~ "It waits on rework."
    assert html =~ "Tool get_status → in rework"
    assert has_element?(view, "pre.voice-history__raw", "side_query")
    assert html =~ "Session ended · ended by a daemon restart"
  end

  test "a torn last record is noted, not shown", %{root: root} do
    write!(root, @id, [started("executor"), %{"type" => "user_turn", "text" => "kept", "at" => "2026-12-10T10:00:01Z"}])
    File.write!(Path.join(root, "#{@id}.ndjson"), ~s({"v":1,"type":"user_turn","text":"lost), [:append])

    {:ok, view, html} = live(build_conn(), "/voice/history/#{@id}")
    assert html =~ "kept"
    refute html =~ "lost"
    assert has_element?(view, "[role=note]", "The last record was cut off by a crash")
  end

  test "the list filters to one target and says so when a target has no past sessions", %{root: root} do
    write!(root, @id, [started("executor"), %{"type" => "session_ended", "reason" => "user_end", "at" => "2026-12-10T10:01:00Z"}])
    write!(root, @other, [started("aiur-team/aiur#7")])

    {:ok, view, _html} = live(build_conn(), "/voice/history?target=executor")
    assert has_element?(view, "#voice-history-#{@id}")
    refute has_element?(view, "#voice-history-#{@other}")

    {:ok, _view, html} = live(build_conn(), "/voice/history?target=aiur-team/aiur%238")
    assert html =~ "No past sessions for this target"
  end

  test "the first, disconnected render is a loading state, never an empty list" do
    html = build_conn() |> get("/voice/history?target=executor") |> html_response(200)
    assert html =~ "Loading past sessions"
    refute html =~ "No past sessions"
  end

  # Guard (passes on main too): the ticket forbids replacing the transcript with a summary.
  test "no element offers to summarise", %{root: root} do
    write!(root, @id, [started("executor")])
    {:ok, _view, list} = live(build_conn(), "/voice/history")
    {:ok, _view, detail} = live(build_conn(), "/voice/history/#{@id}")
    refute list =~ ~r/summari[sz]e/i
    refute detail =~ ~r/summari[sz]e/i
  end

  describe "delete (#4141)" do
    test "a read-only dashboard offers no Delete", %{root: root} do
      EndpointStubs.put(dashboard_writable: false)
      write!(root, @id, [started("executor"), ended()])
      {:ok, view, _html} = live(build_conn(), "/voice/history/#{@id}")
      refute has_element?(view, "button", "Delete")
    end

    test "Delete asks first; Cancel keeps the transcript; confirming removes it", %{root: root} do
      EndpointStubs.put(dashboard_writable: true)
      write!(root, @id, [started("executor"), %{"type" => "user_turn", "text" => "keep me", "at" => "2026-12-10T10:00:01Z"}, ended()])
      {:ok, view, _html} = live(build_conn(), "/voice/history/#{@id}")

      view |> element("button", "Delete") |> render_click()
      assert has_element?(view, "#voice-delete-dialog", "Delete this conversation?")
      assert File.exists?(Path.join(root, "#{@id}.ndjson"))

      view |> element("#voice-delete-cancel") |> render_click()
      refute has_element?(view, "#voice-delete-dialog")
      assert File.exists?(Path.join(root, "#{@id}.ndjson"))

      view |> element("button", "Delete") |> render_click()
      assert {:error, {:live_redirect, %{to: to}}} = view |> element("#voice-delete-confirm") |> render_click()
      assert to == "/voice/history?target=executor&deleted=#{@id}"
      refute File.exists?(Path.join(root, "#{@id}.ndjson"))

      {:ok, _view, html} = live(build_conn(), to)
      assert html =~ "Conversation deleted."
      refute html =~ "voice-history-#{@id}"
    end

    test "an active conversation cannot be deleted from the page", %{root: root} do
      EndpointStubs.put(dashboard_writable: true)
      write!(root, @id, [started("executor")])
      {:ok, view, html} = live(build_conn(), "/voice/history/#{@id}")
      assert has_element?(view, "button[disabled]", "Delete")
      assert html =~ "End the conversation first."
      # A forged event still reaches the store's own refusal.
      render_click(view, "delete")
      view |> element("#voice-delete-confirm") |> render_click()
      assert has_element?(view, "[role=alert]", "End the conversation first.")
      assert File.exists?(Path.join(root, "#{@id}.ndjson"))
    end
  end

  defp ended, do: %{"type" => "session_ended", "reason" => "user_end", "duration_s" => 60, "at" => "2026-12-10T10:01:00Z"}

  defp started(target), do: %{"type" => "session_started", "target" => target, "role_id" => "project", "at" => "2026-12-10T10:00:00Z"}

  defp draft(id, status, text),
    do: %{"type" => "draft", "draft_id" => id, "kind" => "instruction", "status" => status, "text" => text, "target" => "aiur-team/aiur#7", "at" => "2026-12-10T10:00:02Z"}

  defp write!(root, id, records) do
    File.mkdir_p!(root)
    File.chmod!(root, 0o700)
    lines = Enum.map(records, &[Jason.encode!(Map.merge(%{"v" => 1, "conversation_id" => id}, &1)), "\n"])
    File.write!(Path.join(root, "#{id}.ndjson"), lines)
    # The index is derived; drop it so the next read rebuilds from every transcript file.
    File.rm(Path.join(root, "index.ndjson"))
  end

  defp record_count(view), do: ~r/<li id="voice-record-\d+"/ |> Regex.scan(render(view)) |> length()
end
