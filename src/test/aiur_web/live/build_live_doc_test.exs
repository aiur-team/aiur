defmodule AiurWeb.BuildLiveDocTest do
  use Aiur.TestSupport.BuildHome.ProtocolCase

  alias Aiur.BuildOrder.TicketTimelineCache
  alias Aiur.GitHub.{ResourceEvents, ResourceStore}
  alias Aiur.IssueLog.Paths
  alias Aiur.TestSupport.BuildHome.{FixtureSource, TicketDocs}
  alias Aiur.TestSupport.{EndpointStubs, LiveViewAsync}
  alias AiurWeb.BuildOrder.DataSource, as: BuildOrderData

  defmodule Source do
    defdelegate subscribe(opts), to: FixtureSource
    defdelegate snapshot(opts), to: FixtureSource
    defdelegate ticket(id, opts), to: FixtureSource

    def ticket_doc_identity(id, opts) do
      send(opts[:test_pid], {:identity_read, id})

      case opts[:identity_mode] do
        :none -> :no_identity
        :raise -> raise "identity source down"
        _ -> FixtureSource.ticket_doc_identity(id, opts)
      end
    end
  end

  setup do
    owner = self()

    EndpointStubs.put(
      ticket_detail_subscribe_fun: fn identity ->
        send(owner, {:doc_action, :subscribe, identity})
        ResourceEvents.subscribe(BuildOrderData.ticket_resource_key(identity))
      end,
      ticket_detail_unsubscribe_fun: fn identity ->
        send(owner, {:doc_action, :unsubscribe, identity})
        ResourceEvents.unsubscribe(BuildOrderData.ticket_resource_key(identity))
      end,
      ticket_detail_request_fun: fn identity ->
        send(owner, {:doc_action, :request, identity})
        TicketDocs.request(identity)
      end
    )

    :ok
  end

  defp open_view(opts \\ []) do
    Application.put_env(:aiur, :build_data_source, {Source, Keyword.merge([test_pid: self(), dataset: "live"], opts)})
    {:ok, view, _html} = live(build_conn(), "/build")
    LiveViewAsync.render_when_complete(view)
    view
  end

  defp row(index \\ 0), do: Enum.at(data()["sections"]["plan"], index)
  defp identity(id), do: elem(FixtureSource.ticket_doc_identity(id, dataset: "live"), 1)

  defp open_doc(view, id) do
    render_hook(view, "ticket-doc", %{id: id})
    assert_reply(view, %{"kind" => "doc", "id" => ^id, "state" => "available"})
    assert_received {:identity_read, ^id}
    expected = identity(id)
    assert_received {:doc_action, first, ^expected}
    assert first == :subscribe
    assert_received {:doc_action, second, ^expected}
    assert second == :request
    assert_push_event(view, "build-ticket-doc", %{"kind" => "doc", "id" => ^id, "timeline" => _})
    expected
  end

  test "doc reads subscribe before request and remain available in a read-only mount" do
    Phoenix.Config.put(AiurWeb.Endpoint, :dashboard_writable, false)
    view = open_view()
    id = row()["id"]
    selected = open_doc(view, id)
    assert :sys.get_state(view.pid).socket.assigns.doc_identity == selected
    assert :sys.get_state(view.pid).socket.assigns.doc_id == id
  end

  test "switching and closing unsubscribe the exact prior identity" do
    view = open_view()
    first = open_doc(view, row()["id"])
    second_id = row(1)["id"]
    render_hook(view, "ticket-doc", %{id: second_id})
    assert_reply(view, %{"id" => ^second_id, "state" => "available"})
    assert_push_event(view, "build-ticket-doc", %{"kind" => "doc", "id" => ^second_id, "timeline" => _})
    second = identity(second_id)
    assert_received {:doc_action, action, selected}
    assert {action, selected} == {:unsubscribe, first}
    assert_received {:doc_action, action, selected}
    assert {action, selected} == {:subscribe, second}
    assert_received {:doc_action, action, selected}
    assert {action, selected} == {:request, second}
    render_hook(view, "ticket-doc-close", %{})
    assert_received {:doc_action, :unsubscribe, ^second}
    assert :sys.get_state(view.pid).socket.assigns.doc_identity == nil
    assert :sys.get_state(view.pid).socket.assigns.doc_id == nil
    send(view.pid, {:github_resource_changed, %{key: BuildOrderData.ticket_resource_key(second)}})
    render(view)
    refute_push_event(view, "build-ticket-doc", _)
  end

  test "matching updates push rendered body while other identities are ignored" do
    view = open_view()
    id = row()["id"]
    selected = open_doc(view, id)
    other_key = row(1)["id"] |> identity() |> BuildOrderData.ticket_resource_key()
    send(view.pid, {:github_resource_changed, %{key: other_key}})
    render(view)
    refute_push_event(view, "build-ticket-doc", _)

    key = BuildOrderData.ticket_resource_key(selected)
    Phoenix.PubSub.broadcast(Aiur.PubSub, ResourceEvents.topic(key), {:github_resource_changed, %{key: key}})
    assert_push_event(view, "build-ticket-doc", %{"id" => ^id, "state" => "available"})
    assert_received {:doc_action, :request, ^selected}
  end

  test "a cache miss renders unavailable, then the poll or webhook deposit fills the open drawer" do
    EndpointStubs.put(ticket_detail_request_fun: nil, ticket_detail_subscribe_fun: nil, ticket_detail_unsubscribe_fun: nil)

    Aiur.TestSupport.write_workflow_file!(Aiur.Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "fixture/build-home"
    )

    id = row()["id"]
    identity = identity(id)
    key = ResourceStore.key(:issue, identity.owner, identity.repository, id)
    ResourceStore.forget(key)
    on_exit(fn -> ResourceStore.forget(key) end)

    view = open_view()
    render_hook(view, "ticket-doc", %{id: id})
    assert_reply(view, %{"kind" => "doc", "id" => ^id, "state" => "unavailable", "reason" => "cache_miss"})

    now = DateTime.utc_now() |> DateTime.to_iso8601()

    issue = %{
      "node_id" => identity.provider_id,
      "number" => String.to_integer(id),
      "title" => "Cached ticket",
      "body" => "Read from the **shared** issue",
      "html_url" => "https://github.com/fixture/build-home/issues/#{id}",
      "state" => "open",
      "state_reason" => nil,
      "created_at" => now,
      "updated_at" => now
    }

    ResourceStore.put_resource(key, issue, source: :webhook)
    assert_push_event(view, "build-ticket-doc", %{"state" => "available", "body_html" => "<p>Read from the <strong>shared</strong> issue</p>"})
  end

  test "ticket history updates load the timeline into the open modal" do
    view = open_view()
    id = row()["id"]
    open_doc(view, id)

    send(view.pid, {:ticket_history_updated, %{generation: 2}})

    assert_push_event(view, "build-ticket-doc", %{"kind" => "doc", "id" => ^id, "timeline" => %{"items" => items}})
    assert is_list(items)
  end

  test "successful timeline reads scheduled by the LiveView are available" do
    root = Path.join(System.tmp_dir!(), "ticket-timeline-live-#{System.unique_integer([:positive])}")
    previous = Application.get_env(:aiur, :runtime_state_dir)
    Application.put_env(:aiur, :runtime_state_dir, root)
    view = open_view()
    id = row()["id"]
    selected = open_doc(view, id)

    key = Aiur.TrackerIdentity.github_key(selected)
    event_path = Paths.timeline_event_log_path(selected)
    File.mkdir_p!(Path.dirname(event_path))
    timestamp = DateTime.utc_now() |> DateTime.truncate(:second) |> DateTime.to_iso8601()
    File.write!(event_path, "#{timestamp} [event:emit] id=42 ticket.#{selected.identifier}.agent.progress.status: Timeline event\n")
    TicketTimelineCache.put(key, %{events: [], high_water: 0})

    on_exit(fn ->
      if previous, do: Application.put_env(:aiur, :runtime_state_dir, previous), else: Application.delete_env(:aiur, :runtime_state_dir)
      Aiur.TestCleanup.rm_rf!(root)
      TicketTimelineCache.put(key, %{events: [], high_water: 0})
    end)

    send(view.pid, {:ticket_history_updated, %{generation: 3}})

    assert_push_event(view, "build-ticket-doc", %{
      "kind" => "doc",
      "id" => ^id,
      "timeline" => %{"items" => [%{"label" => label}]}
    })

    assert label == "agent.progress.status: Timeline event"
  end

  test "invalid ids leave the open doc unchanged without reading the source" do
    view = open_view()
    selected = open_doc(view, row()["id"])

    for params <- [%{}, %{id: 42}, %{id: %{}}, %{id: "0"}, %{id: "042"}, %{id: "-42"}, %{id: "12345678901"}, %{id: "42\n"}] do
      render_hook(view, "ticket-doc", params)
      assert_reply(view, %{"kind" => "error", "reason" => "invalid_params"})
      assert :sys.get_state(view.pid).socket.assigns.doc_identity == selected
      refute_received {:identity_read, _}
      refute_received {:doc_action, _, _}
    end
  end

  test "request exceptions and exits become unavailable doc replies without crashing" do
    for fun <- [fn _ -> raise "detail source down" end, fn _ -> exit(:detail_source_down) end] do
      EndpointStubs.put(ticket_detail_request_fun: fun)
      view = open_view()
      render_hook(view, "ticket-doc", %{id: row()["id"]})
      assert_reply(view, %{"kind" => "doc", "state" => "unavailable", "body_html" => nil})
      assert Process.alive?(view.pid)
    end
  end

  test "unknown identity and identity-source exceptions have explicit doc states" do
    for {mode, expected} <- [{:none, "identity_unknown"}, {:raise, "unavailable"}] do
      view = open_view(identity_mode: mode)
      render_hook(view, "ticket-doc", %{id: row()["id"]})
      assert_reply(view, %{"kind" => "doc", "state" => ^expected, "body_html" => nil})
      refute_received {:doc_action, _, _}
      assert Process.alive?(view.pid)
    end
  end

  # Future regression guard; not counted as coverage of the new document producer.
  test "opening a ticket does not request its doc" do
    view = open_view()
    id = row()["id"]
    render_hook(view, "open-ticket", %{id: id, loaded: true})
    assert_reply(view, %{"kind" => "ticket"})
    refute_received {:identity_read, _}
    refute_received {:doc_action, _, _}
    assert :sys.get_state(view.pid).socket.assigns.doc_id == nil
  end
end
