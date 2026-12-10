defmodule Aiur.GitHub.TimelineRestartTest do
  use Aiur.TestSupport
  import ExUnit.CaptureLog
  alias Aiur.GitHub.{DispatchAuthorization, ResourceStore, TimelineCache}
  alias Aiur.Issue

  setup do
    dir = Aiur.TestSupport.tmp_root!("timeline-restart")
    Application.put_env(:aiur, :github_resource_store_path, Path.join(dir, "resources.json"))
    restart_store()
    DispatchAuthorization.clear_cache()
    TimelineCache.clear()

    on_exit(fn ->
      Application.delete_env(:aiur, :github_resource_store_path)
      # The store outlives this module; a leaked owner/repo#42 refusal cooldown denied later suites for 60 s (#8898).
      restart_store()
      Aiur.TestCleanup.rm_rf!(dir)
    end)

    :ok
  end

  test "first read after restart revalidates persisted provenance and current allowlist" do
    assert authorize(fn _ -> response("trusted") end).dispatch_authorized?
    reboot()

    assert authorize(fn request ->
             assert request.etag == "timeline-v1"
             {:ok, %{status: 304}}
           end).dispatch_authorized?

    refute authorize(fn _ -> flunk("decision already revalidated") end, ["someone-else"]).dispatch_authorized?
  end

  test "large nested timeline metadata is trimmed while restart retains provenance and the validator" do
    {:ok, %{body: [event]} = reply} = response("trusted")
    large = String.duplicate("x", 270_000)
    oversized = event |> put_in(["actor", "avatar_url"], large) |> put_in(["label", "description"], "unused")
    assert byte_size(Jason.encode!(oversized)) > 256 * 1024

    assert %{dispatch_authorized?: true, dispatch_authorization_actor: "trusted", dispatch_authorization_label_event_id: "10"} =
             authorize(fn _ -> {:ok, %{reply | body: [oversized]}} end)

    key = ResourceStore.key(:issue_timeline, "owner", "repo", 42)
    assert {:ok, %{data: %{"events" => [^event]}, etag: "timeline-v1"}} = ResourceStore.fetch(key)
    reboot()

    assert %{dispatch_authorized?: true, dispatch_authorization_actor: "trusted", dispatch_authorization_label_event_id: "10"} =
             authorize(fn request ->
               assert request.etag == "timeline-v1"
               {:ok, %{status: 304}}
             end)
  end

  test "a refused timeline logs the caller and defers the next authorization without fetching" do
    {:ok, %{body: [event]} = reply} = response("trusted")
    oversized = Map.put(event, "type", String.duplicate("x", 270_000))

    log = capture_log(fn -> assert authorize(fn _ -> {:ok, %{reply | body: [oversized]}} end).dispatch_authorized? end)
    assert log =~ "refused an oversized body"
    assert log =~ ~s(caller="dispatch_authorization")

    DispatchAuthorization.clear_cache()

    assert %{dispatch_authorization: :deferred, dispatch_authorized?: false} =
             authorize(fn _ -> flunk("refused timeline fetched during its cooldown") end)
  end

  test "changed provenance replaces persisted evidence" do
    assert authorize(fn _ -> response("trusted") end).dispatch_authorized?
    reboot()

    refute authorize(fn request ->
             assert request.etag == "timeline-v1"
             response("outsider")
           end).dispatch_authorized?

    reboot()

    refute authorize(fn request ->
             assert request.etag == "timeline-v1"
             {:ok, %{status: 304}}
           end).dispatch_authorized?
  end

  # Future regression guard: non-list stored evidence must remain unusable.
  test "corrupt persisted evidence falls back to an unconditional fetch" do
    key = ResourceStore.key(:issue_timeline, "owner", "repo", 42)
    :ok = ResourceStore.put_resource(key, %{"events" => "corrupt", "single_page" => true, "per_page" => 50}, etag: "bad")
    reboot()

    assert authorize(fn request ->
             refute Map.has_key?(request, :etag)
             response("trusted")
           end).dispatch_authorized?
  end

  test "a scalar corrupt body does not break cold fetch or eviction" do
    key = ResourceStore.key(:issue_timeline, "owner", "repo", 43)
    :ok = ResourceStore.put_resource(key, "corrupt", etag: "bad")
    reboot()

    assert authorize(fn request ->
             refute Map.has_key?(request, :etag)
             response("trusted")
           end).dispatch_authorized?
  end

  test "corrupt nested timeline fields are discarded before revalidation" do
    key = ResourceStore.key(:issue_timeline, "owner", "repo", 42)
    data = %{"events" => [%{"event" => "labeled", "label" => "agent:todo"}], "single_page" => true, "per_page" => 50}
    :ok = ResourceStore.put_resource(key, data, etag: "bad")
    reboot()

    assert authorize(fn request ->
             refute Map.has_key?(request, :etag)
             response("trusted")
           end).dispatch_authorized?
  end

  test "multi-page persisted evidence revalidates each page with its own validator" do
    page_2 = "https://api.github.com/repositories/7/issues/42/timeline?per_page=50&page=2"
    link = {"link", ~s(<#{page_2}>; rel="next")}

    assert authorize(fn request ->
             if request.url == page_2,
               do: put_etag(response("trusted"), "p2"),
               else: {:ok, %{status: 200, body: [], headers: [{"etag", "p1"}, link]}}
           end).dispatch_authorized?

    assert {:ok, %{data: %{"single_page" => false}}} = ResourceStore.fetch(ResourceStore.key(:issue_timeline, "owner", "repo", 42))
    reboot()

    refute authorize(fn request ->
             if request.url == page_2 do
               assert request.etag == "p2"
               response("outsider")
             else
               assert request.etag == "p1"
               {:ok, %{status: 304, headers: [link]}}
             end
           end).dispatch_authorized?
  end

  test "truncated conditional response retries a smaller page with fresh evidence" do
    assert authorize(fn _ -> response("trusted") end).dispatch_authorized?
    reboot()

    refute authorize(fn request ->
             if request.url =~ "per_page=50" do
               assert request.etag == "timeline-v1"
               {:ok, %{status: 200, body: ""}}
             else
               assert request.url =~ "per_page=20"
               refute Map.has_key?(request, :etag)
               response("outsider")
             end
           end).dispatch_authorized?
  end

  test "a persisted smaller page is conditional on the first boot read" do
    assert authorize(fn request ->
             if request.url =~ "per_page=50", do: {:ok, %{status: 200, body: ""}}, else: response("trusted")
           end).dispatch_authorized?

    reboot()

    assert authorize(fn request ->
             assert request.url =~ "per_page=20"
             assert request.etag == "timeline-v1"
             {:ok, %{status: 304}}
           end).dispatch_authorized?
  end

  test "durable timeline bodies are bounded and oldest evidence is evicted" do
    for id <- 1..1_000 do
      data = %{"events" => [], "single_page" => true, "per_page" => 50, "stored_at_ms" => id}
      :ok = ResourceStore.put_resource(ResourceStore.key(:issue_timeline, "owner", "repo", id), data, etag: "old")
    end

    :ok = TimelineCache.put("owner", "repo", "1001", "new", [], true, 50)
    assert ResourceStore.fetch(ResourceStore.key(:issue_timeline, "owner", "repo", 1)) == :miss
    assert {:ok, %{etag: "old"}} = ResourceStore.fetch(ResourceStore.key(:issue_timeline, "owner", "repo", 2))
    assert length(ResourceStore.list_type(:issue_timeline, "owner/repo")) == 1_000
  end

  test "a put after the first does not re-list the persisted store" do
    for id <- 1..1_000 do
      data = %{"events" => [], "single_page" => true, "per_page" => 50, "stored_at_ms" => id}
      :ok = ResourceStore.put_resource(ResourceStore.key(:issue_timeline, "owner", "repo", id), data, etag: "old")
    end

    :ok = TimelineCache.put("owner", "repo", "1001", "new", [], true, 50)

    # Written behind the cache's back: only a per-put full listing would see (and evict) it.
    hidden = ResourceStore.key(:issue_timeline, "owner", "repo", 5_000)
    :ok = ResourceStore.put_resource(hidden, %{"events" => [], "single_page" => true, "per_page" => 50, "stored_at_ms" => 0}, etag: "hidden")
    :ok = TimelineCache.put("owner", "repo", "1002", "new", [], true, 50)

    assert {:ok, %{etag: "hidden"}} = ResourceStore.fetch(hidden)
    assert ResourceStore.fetch(ResourceStore.key(:issue_timeline, "owner", "repo", 2)) == :miss
  end

  defp authorize(request_fun, allowed_users \\ ["trusted"]) do
    issue = %Issue{id: "42", identifier: "42", state: "todo", updated_at: ~U[2026-01-01 00:00:00Z]}
    DispatchAuthorization.authorize(issue, "owner", "repo", "agent", token: "test", allowed_users: allowed_users, request_fun: request_fun)
  end

  defp response(actor) do
    event = %{"id" => 10, "event" => "labeled", "label" => %{"name" => "agent:todo"}, "actor" => %{"login" => actor}, "created_at" => "2026-01-01T00:00:00Z"}
    {:ok, %{status: 200, body: [event], headers: [{"etag", "timeline-v1"}]}}
  end

  defp put_etag({:ok, response}, etag), do: {:ok, %{response | headers: [{"etag", etag}]}}

  defp reboot do
    :ok = ResourceStore.flush()
    restart_store()
    DispatchAuthorization.clear_cache()
  end

  defp restart_store do
    :ok = Supervisor.terminate_child(Aiur.Supervisor, ResourceStore)
    {:ok, _} = Supervisor.restart_child(Aiur.Supervisor, ResourceStore)
  end
end
