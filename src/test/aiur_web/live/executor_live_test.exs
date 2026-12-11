Code.require_file("../../aiur/conversation/journal_support.exs", __DIR__)

defmodule AiurWeb.ExecutorLiveTest do
  use Aiur.TestSupport.BuildHome.ProtocolCase
  import Aiur.TestSupport.BuildHome.ProtocolCase, except: [source: 1]
  import Aiur.Conversation.TestSupport
  alias Aiur.Conversation.{Ingest, Ref, Store, TestSupport}
  alias Aiur.Executor.{CapabilityProvider, HarnessState, Session, SessionIngest}
  alias AiurWeb.Endpoint

  setup context do
    context = TestSupport.setup(context)
    previous = Application.fetch_env(:aiur, :executor_state_dir)
    Application.put_env(:aiur, :executor_state_dir, Path.join(context.root, "executor"))
    start_supervised!({Session, instance_key: "executor-view"})
    monitor = Process.whereis(Aiur.Capabilities.Monitor)
    if monitor, do: :sys.suspend(monitor)
    previous_report = :ets.lookup(:aiur_capabilities, :report)
    :ets.insert(:aiur_capabilities, {:report, {%{capabilities: %{}}, System.monotonic_time(:millisecond), nil}})

    on_exit(fn ->
      :ets.delete(:aiur_capabilities, :report)
      :ets.insert(:aiur_capabilities, previous_report)
      if monitor && Process.alive?(monitor), do: :sys.resume(monitor)

      case previous do
        {:ok, value} -> Application.put_env(:aiur, :executor_state_dir, value)
        :error -> Application.delete_env(:aiur, :executor_state_dir)
      end
    end)

    context
  end

  defp footer(path \\ "/") do
    {:ok, page, _html} = live(build_conn(), path)
    footer = find_live_child(page, "executor-footer-live")
    {page, footer, render(footer)}
  end

  test "footer on every dashboard page: label, state and a collapsed circle expand button" do
    for path <- ["/", "/commands", "/analytics", "/streamdeck"] do
      {_page, view, _html} = footer(path)
      assert has_element?(view, "#executor-footer .executor-footer__label", "Executor")
      assert has_element?(view, "#executor-footer-state", "not attached")
      assert has_element?(view, "#executor-footer-toggle[aria-expanded=false][aria-controls=executor-footer-panel]")
      assert has_element?(view, "#executor-footer-panel[hidden]")
    end
  end

  test "worker conversation pages carry no footer" do
    {:ok, page, _html} = live(build_conn(), "/conversations/" <> Ref.conversation_id(Ref.executor()))
    refute has_element?(page, "#executor-footer")
  end

  test "no binding is not opted in, never idle, with the attach command" do
    {_page, view, html} = footer()
    assert has_element?(view, "#executor-footer[data-state=not_opted_in]")
    assert html =~ "aiur executor-attach --harness claude"
    assert html =~ "--harness codex"
    assert has_element?(view, "#executor-frame a[href='https://aiur.team/docs/guide/gui#executor']")
    refute render(element(view, "#executor-footer-state")) =~ "idle"
    refute html =~ "age unknown"
  end

  test "awaiting first hook updates to detached on refresh" do
    assert {:ok, binding} = Session.attach(%{harness: "claude"})
    {_page, view, html} = footer()
    assert has_element?(view, "[data-state=awaiting_hook]")
    assert html =~ "Waiting for the Executor session"
    assert html =~ "aiur executor-attach --check"
    assert {:ok, _} = Session.detach(binding.binding_id, :detached)
    send(view.pid, :age_tick)
    assert has_element?(view, "#executor-footer[data-state=ended]")
    assert render(element(view, "#executor-footer-state")) |> String.downcase() =~ "ended"
  end

  test "detached and removed bindings preserve history", %{ref: ref} do
    assert {:ok, binding} = Session.attach(%{harness: "claude"})
    Ingest.append(ref, source(), [event(1), event(2)])
    assert :ok = flush(ref)
    assert {:ok, _} = Session.detach(binding.binding_id, :detached)
    {_page, view, html} = footer()
    assert html =~ "message 1"
    assert has_element?(view, "#executor-footer[data-state=ended]")
    stop_supervised!(Session)
    send(view.pid, :age_tick)
    assert has_element?(view, "[data-state=ended]")
    assert has_element?(view, "#entry-2", "message 2")
  end

  test "read-only keeps live tail without a composer", %{ref: ref} do
    Phoenix.Config.put(Endpoint, :dashboard_writable, false)
    assert {:ok, binding} = Session.attach(%{harness: "claude"})
    assert {:ok, _} = Session.bind_provider_session(binding.binding_id, %{session_id: "session-one"})
    {_page, view, html} = footer()
    assert html =~ "Read-only Executor view"
    refute has_element?(view, "#conversation-composer")
    Ingest.append(ref, source(), [event(1)])
    assert :ok = flush(ref)
    assert has_element?(view, "#entry-1", "message 1")
    assert has_element?(view, "#executor-footer[data-state=live]")
  end

  test "chat pane: messages are aiur-chat bubbles with author and time, tool work is an activity row", %{ref: ref} do
    Phoenix.Config.put(Endpoint, :dashboard_writable, true)
    assert {:ok, binding} = Session.attach(%{harness: "claude"})
    assert {:ok, _} = Session.bind_provider_session(binding.binding_id, %{session_id: "session-one"})
    at = DateTime.utc_now()

    Ingest.append(ref, source(), [
      %{role: "user", msg_id: "ask", body: "Is the PR safe to merge?", timestamp: at},
      %{role: "command", msg_id: "checks", payload: %{command: "gh pr checks 1", output: "ok", exit_code: 2}, timestamp: at},
      %{role: "assistant", msg_id: "answer", body: "Yes, CI is green.", timestamp: at}
    ])

    assert :ok = flush(ref)
    {_page, view, _html} = footer()
    assert has_element?(view, "#executor-footer-entries.aiur-chat")
    assert has_element?(view, "#entry-1 .aiur-chat__message[data-role=operator] .aiur-chat__author", "You")
    assert has_element?(view, "#entry-1 .aiur-chat__message[data-role=operator] .aiur-chat__text", "Is the PR safe to merge?")
    assert has_element?(view, "#entry-2 .executor-chat__activity[data-kind=command]", "Exit 2")
    refute has_element?(view, "#entry-2 .aiur-chat__message")
    assert has_element?(view, "#entry-3 .aiur-chat__message[data-role=agent] .aiur-chat__author", "Executor")
    hhmm = Calendar.strftime(at, "%H:%M")
    assert has_element?(view, "#entry-3 time.aiur-chat__time[datetime]", hhmm)
    refute render(element(view, "#executor-footer-entries")) =~ "· agent · message"
  end

  test "chat pane composer is the aiur-style composer" do
    Phoenix.Config.put(Endpoint, :dashboard_writable, true)
    assert {:ok, binding} = Session.attach(%{harness: "claude"})
    assert {:ok, _} = Session.bind_provider_session(binding.binding_id, %{session_id: "session-one"})
    {_page, view, _html} = footer()
    assert has_element?(view, "#executor-footer form#conversation-composer.aiur-composer textarea.aiur-composer__input[placeholder='Message the Executor']")
    assert has_element?(view, "#executor-footer #conversation-composer button.aiur-button", "Send")
  end

  test "Executor status refreshes on a hook and advances the last-heard age on a tick" do
    now = DateTime.utc_now()
    clock = start_supervised!({Agent, fn -> now end})
    harness = start_supervised!({HarnessState, clock: fn -> Agent.get(clock, & &1) end, interval_ms: nil})
    assert {:ok, binding} = Session.attach(%{harness: "claude"})
    assert {:ok, _} = Session.bind_provider_session(binding.binding_id, %{session_id: "session-one"})
    {_page, view, _html} = footer()
    assert render_async(view, 3_000) =~ "Status unknown"

    event = %{event: "UserPromptSubmit", observed_at: now}
    send(harness, {:executor_hook, event})
    assert %{state: :working} = HarnessState.snapshot(harness)
    :ok = Phoenix.PubSub.broadcast(Aiur.PubSub, SessionIngest.topic(), {:executor_hook, event})
    _ = :sys.get_state(view.pid)
    _ = render_async(view, 3_000)
    assert has_element?(view, "#executor-footer-state [data-state=working] time", "0 seconds ago")

    Agent.update(clock, fn time -> DateTime.add(time, 5, :second) end)
    send(view.pid, :executor_status_tick)
    _ = :sys.get_state(view.pid)
    _ = render_async(view, 3_000)
    assert has_element?(view, "#executor-status-header [data-state=working] time", "5 seconds ago")

    assert {:ok, _} = Session.detach(binding.binding_id, :detached)
    :ok = Phoenix.PubSub.broadcast(Aiur.PubSub, SessionIngest.topic(), {:executor_hook, %{event: "SessionEnd", observed_at: now}})
    _ = :sys.get_state(view.pid)
    _ = render_async(view, 3_000)
    assert has_element?(view, "#executor-footer-state [data-state=ended]", "Ended")
  end

  test "unreadable transcript and unsupported capture retain history", %{ref: ref} do
    Ingest.append(ref, source(), [event(1)])
    Ingest.gap(ref, :source_unreadable, DateTime.utc_now(), DateTime.utc_now())
    assert :ok = flush(ref)
    :ets.insert(:aiur_capabilities, {:report, {%{capabilities: %{"executor.conversation" => %{state: :unsupported, reason: :fixture_unsupported}}}, System.monotonic_time(:millisecond), nil}})
    {_page, view, html} = footer()
    assert has_element?(view, "#entry-1", "message 1")
    assert html =~ "Executor transcript unreadable (source_unreadable)"
    assert html =~ "Executor transcript unsupported: fixture_unsupported"
  end

  test "corrupt journal is unavailable rather than not attached", %{ref: ref, dir: dir} do
    Ingest.append(ref, source(), [event(1)])
    assert :ok = flush(ref)
    File.write!(Store.segment_path(dir, 1), "broken\n")
    {_page, view, _} = footer()
    assert has_element?(view, "#executor-footer[data-state=unavailable]")
    refute has_element?(view, "[data-state=not_opted_in]")
  end

  test "/executor redirects to the expanded footer and old positions to full history" do
    assert redirected_to(get(build_conn(), "/executor")) == "/#executor"
    id = Ref.conversation_id(Ref.executor())
    assert redirected_to(get(build_conn(), "/executor?pos=3")) == "/conversations/#{URI.encode(id, &URI.char_unreserved?/1)}?pos=3"
  end

  test "navigation no longer lists Executor; the capability route still resolves" do
    {:ok, view, _} = live(build_conn(), "/")
    refute has_element?(view, "#ax-nav a", "Executor")
    refute has_element?(view, "a[href='/executor']")
    assert CapabilityProvider.evaluate(%{})["executor.conversation"].route == "/executor"
  end
end
