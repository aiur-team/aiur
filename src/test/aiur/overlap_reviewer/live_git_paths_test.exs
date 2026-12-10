defmodule Aiur.OverlapReviewer.LiveGitPathsTest do
  use ExUnit.Case, async: true

  alias Aiur.OverlapReviewer.LiveGitPaths
  alias Aiur.Workspace.WipPreservation.Command

  @tag :tmp_dir
  test "a sweep batches missing commits into one fetch and diffs at their merge bases", %{tmp_dir: dir} do
    source = Path.join(dir, "source")
    cache = Path.join(dir, "cache.git")
    File.mkdir_p!(source)
    git!(source, ["init", "--quiet"])
    git!(source, ["config", "uploadpack.allowFilter", "true"])

    base = commit!(source, "base", "common", [])
    first = commit!(source, "first", "first change", [base])
    second = commit!(source, "second", "second change", [base])
    advanced = commit!(source, "advanced", "base-only change", [base])

    # file:// uses upload-pack even though the fixture runs on the same host.
    remote = "file://" <> source
    rows = [%{base: advanced, head: first}, %{base: advanced, head: second}]
    paths = %{{advanced, first} => ["first change"], {advanced, second} => ["second change"]}
    opts = [run: &record_fetch/3]

    assert LiveGitPaths.read(rows, cache, remote, nil, opts) == paths
    assert_received {:fetch, args}
    assert Enum.sort(Enum.take(args, -3)) == Enum.sort([advanced, first, second])
    refute_received {:fetch, _}

    assert LiveGitPaths.read(rows, cache, remote, nil, opts) == paths
    refute_received {:fetch, _}

    missing = %{base: advanced, head: String.duplicate("1", 40)}
    assert LiveGitPaths.read([missing | rows], cache, remote, nil, opts) == paths
    assert_received {:fetch, args}
    assert List.last(args) == missing.head
    refute_received {:fetch, _}
  end

  defp commit!(repo, ref, file, parents) do
    path = Path.join(repo, file)
    File.write!(path, file)
    git!(repo, ["add", "-A"])
    tree = git!(repo, ["write-tree"])
    commit = git!(repo, ["commit-tree", "--no-gpg-sign", tree, "-m", ref] ++ Enum.flat_map(parents, &["-p", &1]))
    git!(repo, ["update-ref", "refs/heads/#{ref}", commit])
    if parents != [], do: File.rm!(path)
    commit
  end

  defp git!(repo, args) do
    identity = [
      {"GIT_AUTHOR_NAME", "Test"},
      {"GIT_AUTHOR_EMAIL", "test@example.com"},
      {"GIT_COMMITTER_NAME", "Test"},
      {"GIT_COMMITTER_EMAIL", "test@example.com"}
    ]

    assert {output, 0} = System.cmd("git", ["-C", repo | args], env: identity, stderr_to_stdout: true)
    String.trim(output)
  end

  defp record_fetch(command, args, opts) do
    case args do
      ["-C", _repo, "fetch" | fetch_args] -> send(self(), {:fetch, fetch_args})
      _ -> :ok
    end

    Command.run(command, args, opts)
  end
end
