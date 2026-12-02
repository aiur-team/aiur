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
end
