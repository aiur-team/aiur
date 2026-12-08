defmodule Aiur.LandingWatch.BaseConflictNoticeTest do
  use ExUnit.Case, async: false

  alias Aiur.Events.Exchange
  alias Aiur.LandingWatch.BaseConflictNotice

  setup do
    root = Path.join(System.tmp_dir!(), "base-conflict-#{System.unique_integer([:positive])}")
    origin = Path.join(root, "origin")
    workspace = Path.join(root, "workspace")
    File.mkdir_p!(origin)
    on_exit(fn -> File.rm_rf!(root) end)

    git!(origin, ["init", "--quiet", "--initial-branch=main"])
    commit!(origin, "a.txt", "base\n")
    git!(root, ["clone", "--quiet", origin, workspace])
    commit!(workspace, "a.txt", "worker\n")

    exchange = :"base_conflict_exchange_#{System.unique_integer([:positive])}"
    start_supervised!({Exchange, name: exchange})

    %{root: root, origin: origin, workspace: workspace, exchange: exchange}
  end

  test "a conflicting base push sends the live worker one message with the files", context do
    server = start_notice(context, [row(context)])
    commit!(context.origin, "a.txt", "main\n")
    base_sha = git!(context.origin, ["rev-parse", "HEAD"])

    push(context)
    assert_receive {:sent, "17", text, opts}, 5_000
    assert text =~ "- a.txt"
    assert text =~ base_sha
    assert opts[:message_id] == "base-conflict-17-#{base_sha}"

    push(context)
    settle(server)
    refute_received {:sent, _, _, _}
  end

  test "a non-conflicting base push sends no message", context do
    server = start_notice(context, [row(context)])
    commit!(context.origin, "other.txt", "main\n")

    push(context)
    settle(server)
    refute_received {:sent, _, _, _}
  end

  test "tickets that are not being worked are left to the existing conflict paths", context do
    server = start_notice(context, [%{row(context) | tracker_state: "ci-wait"}, %{row(context) | state: :paused}])
    commit!(context.origin, "a.txt", "main\n")

    push(context)
    settle(server)
    refute_received {:sent, _, _, _}
  end

  test "a remote worker is checked at its pushed branch", context do
    git!(context.origin, ["fetch", "--quiet", context.workspace, "HEAD:refs/heads/aiur/17"])
    remote_row = %{row(context) | worker_host: "builder", tracker_state: "rework"}
    start_notice(context, [remote_row], branch_ref_fun: fn "17" -> %{ref: "refs/heads/aiur/17", sha: "unused"} end)
    commit!(context.origin, "a.txt", "main\n")

    push(context)
    assert_receive {:sent, "17", _text, _opts}, 5_000
  end

  defp start_notice(context, rows, extra \\ []) do
    parent = self()

    opts =
      [
        name: nil,
        base: "main",
        exchange: context.exchange,
        debounce_ms: 0,
        status_fun: fn -> rows end,
        send_fun: fn id, text, opts ->
          send(parent, {:sent, id, text, opts})
          {:ok, 1}
        end,
        conflict_remote: context.origin,
        conflict_cache: Path.join(context.root, "cache.git")
      ] ++ extra

    start_supervised!({BaseConflictNotice, opts})
  end

  defp row(context), do: %{state: :running, identifier: "17", workspace_path: context.workspace, worker_host: nil, tracker_state: "in-progress"}

  defp push(context), do: Exchange.publish("system.main.branch.push", %{}, context.exchange)

  # The publish is already in the server's mailbox, so this waits for its check to finish.
  defp settle(server, attempts \\ 500) do
    case :sys.get_state(server) do
      %{task: nil, timer: nil} ->
        :ok

      _busy when attempts > 0 ->
        Process.sleep(10)
        settle(server, attempts - 1)
    end
  end

  defp commit!(repo, file, content) do
    File.write!(Path.join(repo, file), content)
    git!(repo, ["add", file])
    git!(repo, ["commit", "--quiet", "-m", file])
  end

  defp git!(dir, args) do
    {output, 0} = System.cmd("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t" | args], stderr_to_stdout: true)
    String.trim(output)
  end
end
