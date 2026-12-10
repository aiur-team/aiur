defmodule AiurWeb.BuildLiveQueueOrderTest do
  use Aiur.TestSupport.BuildHome.ProtocolCase
  alias Aiur.TestSupport.{EndpointStubs, LiveViewAsync}
  alias AiurWeb.Endpoint

  defp open_view(writable \\ true) do
    Phoenix.Config.put(Endpoint, :dashboard_writable, writable)
    {:ok, view, _html} = live(build_conn(), "/build")
    LiveViewAsync.render_when_complete(view)
    view
  end

  defp set(id, name, rank, progress), do: %{queue_id: id, name: name, set_rank: rank, kind: :list, held: false, progress: progress}

  # Stored out of rank order, so a reply that skipped the sort would list "later" first.
  @unresolved %{completed: nil, resolved: 0, total: 3, percent: nil, resolution: :unresolved}
  @resolved %{completed: 2, resolved: 4, total: 4, percent: 50, resolution: :resolved}
  defp show(queues \\ [set("q-0001", "later", 1, @unresolved), set("q-0000", "first", 0, @resolved)]),
    do: fn -> %{status: :running, queues: queues} end

  test "queue-sets lists sets in rank order and keeps unknown progress nil" do
    # "torn" claims a resolved reading over half its members; ProgressRenderer fails it closed.
    torn = set("q-0002", "torn", 2, %{completed: 1, resolved: 2, total: 4, percent: 25, resolution: :resolved})
    EndpointStubs.put(build_queue_show_fun: show([set("q-0001", "later", 1, @unresolved), torn, set("q-0000", "first", 0, @resolved)]))
    view = open_view()
    render_hook(view, "queue-sets", %{})

    assert_reply(view, %{
      "state" => "ok",
      "sets" => [
        %{"name" => "first", "kind" => "list", "held" => false, "completed" => 2, "total" => 4},
        %{"name" => "later", "completed" => nil, "total" => 3},
        %{"name" => "torn", "completed" => nil, "total" => 4}
      ]
    })
  end

  defp command(id, ticket, minute, media, options \\ []),
    do: %{decision_id: id, ticket: %{identifier: ticket}, created_at: DateTime.add(~U[2026-01-01 00:00:00Z], minute, :minute), media: media, options: options}

  defp image(id, alt \\ nil), do: %{kind: :image, attachment_id: id, alt_text: alt}

  test "queue-sets gives each set its tickets and the newest Command images on them" do
    items = [%{number: 11, state: :ready}, %{number: 12, state: :done}]
    queue = set("q-0000", "f4-home", 0, @resolved) |> Map.put(:items, items)

    commands = [
      command("dec-old", "11", 1, [image("med_old", "first mock")]),
      command("dec-new", "12", 5, [%{kind: :video, attachment_id: "med_clip"}], [%{media: [image("med_new")]}]),
      command("dec-other", "99", 9, [image("med_elsewhere")])
    ]

    EndpointStubs.put(build_queue_show_fun: show([queue]), build_feature_decisions_fun: fn -> commands end)
    view = open_view()
    render_hook(view, "queue-sets", %{})

    assert_reply(view, %{
      "sets" => [
        %{
          "tickets" => [%{"number" => 11, "state" => "ready"}, %{"number" => 12, "state" => "done"}],
          "images" => [
            %{"url" => "/commands/dec-new/media/med_new", "ticket" => "12"},
            %{"url" => "/commands/dec-old/media/med_old", "ticket" => "11", "alt" => "first mock"}
          ]
        }
      ]
    })
  end

  test "an unreadable Command store leaves images unknown, not empty" do
    queue = set("q-0000", "f4-home", 0, @resolved) |> Map.put(:items, [%{number: 11, state: :ready}])
    EndpointStubs.put(build_queue_show_fun: show([queue]), build_feature_decisions_fun: fn -> exit(:timeout) end)
    view = open_view()
    render_hook(view, "queue-sets", %{})
    assert_reply(view, %{"sets" => [%{"name" => "f4-home", "images" => nil}]})
  end

  test "queue-sets reports a stopped queue as unavailable with its status" do
    EndpointStubs.put(build_queue_show_fun: fn -> %{status: :disabled, queues: []} end)
    view = open_view()
    render_hook(view, "queue-sets", %{})
    assert_reply(view, %{"state" => "unavailable", "reason" => "disabled", "sets" => []})
  end

  test "queue-order moves the set through the order mutation and pushes the stored order" do
    owner = self()
    EndpointStubs.put(build_queue_show_fun: show(), build_queue_order_fun: fn name, to -> send(owner, {:order, name, to}) && :ok end)
    view = open_view()
    render_hook(view, "queue-order", %{name: "later", to: 0})
    assert_reply(view, %{"kind" => "queue-order", "name" => "later", "to" => 0, "state" => "pending"})
    LiveViewAsync.render_when_complete(view)
    assert_received {:order, "later", 0}
    assert_push_event(view, "build-queue-order", %{"kind" => "queue-order-result", "name" => "later", "ok" => true, "sets" => %{"state" => "ok", "sets" => [_, _]}})
    assert :sys.get_state(view.pid).socket.assigns.queue_order_pending == nil
  end

  test "queue-order refusals and exits keep their cause" do
    EndpointStubs.put(build_queue_show_fun: show())
    view = open_view()

    for {result, reason} <- [{{:error, :invalid_position}, "invalid_position"}, {{:error, :not_found}, "not_found"}, {{:error, :weird}, "refused"}, :exit] do
      fun = if result == :exit, do: fn _, _ -> exit(:boom) end, else: fn _, _ -> result end
      reason = if result == :exit, do: "outcome_unknown", else: reason
      EndpointStubs.put(build_queue_order_fun: fun)
      render_hook(view, "queue-order", %{name: "first", to: 1})
      assert_reply(view, %{"state" => "pending"})
      LiveViewAsync.render_when_complete(view)
      assert_push_event(view, "build-queue-order", %{"ok" => false, "reason" => ^reason})
    end
  end

  test "read-only dashboards and invalid params never call the mutation" do
    owner = self()
    EndpointStubs.put(build_queue_show_fun: show(), build_queue_order_fun: fn _, _ -> send(owner, :unexpected_order) end)
    view = open_view(false)
    render_hook(view, "queue-order", %{name: "first", to: 1})
    assert_reply(view, %{"kind" => "error", "reason" => "read_only"})
    view = open_view()

    for params <- [%{}, %{name: "first"}, %{name: "", to: 0}, %{name: "first", to: -1}, %{name: "first", to: "1"}, %{name: 3, to: 0}] do
      render_hook(view, "queue-order", params)
      assert_reply(view, %{"kind" => "error", "reason" => "invalid_params"})
    end

    refute_received :unexpected_order
  end
end
