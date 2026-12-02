defmodule Aiur.Workspace.RestackCredentialsBoundaryTest do
  use ExUnit.Case, async: false

  alias Aiur.Workspace.RestackGit

  test "restack git uses daemon auth in its child env without exporting a credential path" do
    workspace = Aiur.TestSupport.tmp_root!("restack-credential-boundary")
    File.mkdir_p!(workspace)
    previous_token = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "daemon-publication-token")

    on_exit(fn ->
      Aiur.TestCleanup.rm_rf!(workspace)

      if previous_token, do: System.put_env("GITHUB_TOKEN", previous_token), else: System.delete_env("GITHUB_TOKEN")
    end)

    args = ["config", "--get", "http.https://github.com/.extraheader"]
    {header, 0} = RestackGit.run(workspace, args)
    assert String.trim(header) == "AUTHORIZATION: basic " <> Base.encode64("x-access-token:daemon-publication-token")
  end
end
