defmodule AiurWeb.Build.IndexGithubReadsTest do
  use Aiur.TestSupport.BuildHome.ProtocolCase

  @token_key {Aiur.GitHub.Access.Token, :resolved_token}

  setup do
    previous_options = Application.get_env(:aiur, :github_transport_test_options)
    previous_token = System.get_env("GITHUB_TOKEN")
    previous_cached = :persistent_term.get(@token_key, :unset)
    :persistent_term.erase(@token_key)
    System.put_env("GITHUB_TOKEN", "test-gh-token")
    Application.put_env(:aiur, :github_transport_test_options, plug: {Req.Test, __MODULE__})
    Req.Test.set_req_test_to_shared(%{})

    on_exit(fn ->
      if previous_options,
        do: Application.put_env(:aiur, :github_transport_test_options, previous_options),
        else: Application.delete_env(:aiur, :github_transport_test_options)

      restore_env("GITHUB_TOKEN", previous_token)
      if previous_cached == :unset, do: :persistent_term.erase(@token_key), else: :persistent_term.put(@token_key, previous_cached)
    end)
  end

  test "loading the Build view repeatedly makes no GitHub REST request" do
    parent = self()

    Req.Test.stub(__MODULE__, fn conn ->
      send(parent, {:rest_request, conn.request_path})
      Req.Test.json(conn, [])
    end)

    for _ <- 1..5 do
      {:ok, view, _html} = live(build_conn(), "/build")
      render_async(view)
    end

    refute_received {:rest_request, _path}
  end

  test "hydrating a seeded ticket's blocked_by repeatedly is served from cache with no REST request" do
    parent = self()
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    Aiur.GitHub.ResourceStore.reset()
    on_exit(&Aiur.GitHub.ResourceStore.reset/0)

    Req.Test.stub(__MODULE__, fn conn ->
      send(parent, {:rest_request, conn.request_path})
      Req.Test.json(conn, [])
    end)

    blocker = %{"number" => 3, "state" => "open", "repository_url" => "https://api.github.com/repos/owner/repo"}
    Aiur.GitHub.ResourceStore.put_resource(Aiur.GitHub.ResourceStore.key(:issue_blocked_by, "owner", "repo", "77"), [blocker], source: :fetch)
    Aiur.GitHub.ResourceStore.put_resource(Aiur.GitHub.ResourceStore.key(:issue, "owner", "repo", "3"), blocker, source: :fetch)

    document = %{items: [%{issue_id: "77", queue_id: "q"}, %{issue_id: "78", queue_id: "q"}], queues: [%{id: "q", kind: :list}]}

    for _ <- 1..5 do
      {:ok, view, _html} = live(build_conn(), "/build")
      render_async(view)
      result = Aiur.BuildQueue.ReadModel.NativeBlockers.read(document, %{}, Aiur.GitHub.Tracker, MapSet.new())
      assert result["77"] == {:ok, [%{number: 3, state: nil, open?: true}]}
      assert result["78"] == {:unknown, :blockers_not_observed}
    end

    refute_received {:rest_request, _path}
  end
end
