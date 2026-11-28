defmodule AiurWeb.BuildLiveConversationLongEntryTest do
  use Aiur.TestSupport.BuildHome.ProtocolCase

  alias Aiur.TestSupport.EndpointStubs
  alias Aiur.TestSupport.LiveViewAsync

  defmodule Source do
    @long String.duplicate("é", 9_000)

    def long, do: @long
    def prepare(ref, _opts), do: {:ok, Map.merge(ref, %{handle: nil, path: nil, running: nil})}

    def tail(_ref, _cursor, _opts) do
      entries = [
        %{id: "t:0", k: "say", at: nil, text: "before"},
        %{id: "t:1", k: "tool", at: nil, name: "bash", arg: "cat big", res: @long, summary: "cat big", bad: false},
        %{id: "t:2", k: "tool", at: nil, name: "bash", arg: "oops", res: 42, bad: false},
        %{id: "t:3", k: "say", at: nil, text: "after"}
      ]

      {:ok, %{state: :ended, entries: entries, before: nil, last: "t:3", more?: false, live?: false, observed_at: nil}}
    end

    def page(_ref, _cursor, _opts), do: {:ok, %{entries: [], before: nil, more?: false}}
    def subscribe(_ref, _opts), do: :ok
    def unsubscribe(_ref, _opts), do: :ok
  end

  setup do
    previous = Application.get_env(:aiur, :build_conversation_source)
    Application.put_env(:aiur, :build_conversation_source, Source)
    EndpointStubs.scope(build_events_timer: fn _pid, _message, _ms -> make_ref() end)

    on_exit(fn ->
      if previous,
        do: Application.put_env(:aiur, :build_conversation_source, previous),
        else: Application.delete_env(:aiur, :build_conversation_source)
    end)
  end

  test "one over-length res opens the conversation with every entry and marks the long one truncated" do
    {:ok, view, _} = live(build_conn(), "/build")
    LiveViewAsync.render_when_complete(view)
    [ticket | _] = Enum.filter(data()["sections"]["hist"] ++ data()["sections"]["now"], &(&1["agent"] != nil and &1["start"] != nil))

    render_hook(view, "conversation-page", %{id: ticket["id"]})
    assert_reply(view, %{"kind" => "conversation", "entries" => entries})

    assert Enum.map(entries, & &1["id"]) == ~w(t:0 t:1 t:2 t:3)
    assert [%{"text" => "before"}, long, invalid, %{"text" => "after"}] = entries

    marker = "… [truncated, #{byte_size(Source.long())} bytes]"
    assert String.ends_with?(long["res"], marker)
    assert String.length(long["res"]) == 8_001
    assert String.starts_with?(Source.long(), String.replace_suffix(long["res"], marker, ""))

    assert %{"k" => "sys", "text" => "Entry unavailable"} = invalid
  end
end
