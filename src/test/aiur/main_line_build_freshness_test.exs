defmodule Aiur.MainLineBuildFreshnessTest do
  use ExUnit.Case, async: true

  alias Aiur.MainLineBuild
  alias Aiur.TestCleanup

  test "shows the build age and commits behind the cached tracking tip" do
    root = Aiur.TestSupport.tmp_root!("build-freshness")
    File.mkdir_p!(root)
    on_exit(fn -> TestCleanup.rm_rf!(root) end)
    git(root, ["init", "-q"])
    git(root, ["commit", "--allow-empty", "-qm", "Deployed"])
    deployed = git(root, ["rev-parse", "HEAD"])
    git(root, ["commit", "--allow-empty", "-qm", "New main change (#27)"])
    tip = git(root, ["rev-parse", "HEAD"])
    git(root, ["update-ref", "refs/remotes/origin/main", tip])

    now = DateTime.utc_now()
    built_at = DateTime.add(now, -90, :second)
    stamp_path = Path.join(root, "AIUR_BUILD_STAMP")
    File.write!(stamp_path, "repo_root=#{root}\nsource_sha=#{deployed}\nbuilt_at=#{DateTime.to_iso8601(built_at)}\n")
    opts = [stamp_path: stamp_path, now: now, base_branch: "main"]

    build = MainLineBuild.current(opts)
    assert %{age_seconds: 90, commits_behind: 1, tip_pr: 27} = build
    assert MainLineBuild.status_line(build) =~ "built 1m 30s ago · 1 commits behind origin/main (#27)"

    git(root, ["update-ref", "-d", "refs/remotes/origin/main"])
    unknown = MainLineBuild.current(opts)
    assert unknown.commits_behind == nil
    assert MainLineBuild.status_line(unknown) =~ "unknown commits behind origin/main"
  end

  defp git(root, args) do
    {output, 0} = System.cmd("git", ["-C", root, "-c", "user.name=Test", "-c", "user.email=test@example.test" | args], stderr_to_stdout: true)
    String.trim(output)
  end
end
