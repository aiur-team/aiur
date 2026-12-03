defmodule Aiur.Workspace.TrashTest do
  use Aiur.TestSupport

  import Aiur.WipPreservationFixtures, only: [clone_at!: 2, runtime_state_dir!: 1]

  alias Aiur.Config.Schema.Workspace
  alias Aiur.Workflow
  alias Aiur.Workspace.{Remove, Trash}

  setup :runtime_state_dir!

  test "terminal removal warns before moving ignored and untracked outputs, and links survive expiry", %{test_root: root, state_dir: state} do
    shared = Path.join(root, "media-library")
    File.mkdir_p!(shared)

    configure!(root, """
      output_warning_bytes: 4096
      persistent_paths:
        shared/media: #{shared}
    """)

    checkout = checkout!(root, "RENDER")
    assert {:ok, ^checkout} = Aiur.Workspace.create_for_issue("RENDER")
    File.rm!(Path.join(checkout, "shared/media"))
    assert :ok = Aiur.Workspace.run_before_run_hook(checkout, "RENDER")
    File.write!(Path.join(checkout, "shared/media/keep"), "shared render")
    File.write!(Path.join(checkout, ".git/info/exclude"), "render/\nshared/\n")
    write_output!(checkout, "render", 128_000)
    write_output!(checkout, "draft", 32_000)

    private_state = Path.join(root, "sandbox-state")
    install_test_scope!(private_state)
    Process.put(:memory_tracker_recipient, self())

    guard = fn ->
      if File.exists?(checkout) do
        case Process.get(:trash_guard_calls, 0) do
          2 ->
            assert_received {:memory_tracker_comment, "RENDER", body}
            assert body =~ ~s("render")
            assert body =~ ~s("draft")
            assert body =~ ~r/before \d{4}-\d{2}-\d{2}T/
            assert body =~ "size cap can purge files sooner"
            Process.put(:trash_guard_calls, 3)

          calls ->
            Process.put(:trash_guard_calls, calls + 1)
        end
      end

      :ok
    end

    assert {:ok, [^checkout]} = Remove.remove(checkout, nil, terminal?: true, destroy_guard: guard)
    assert Process.get(:trash_guard_calls) == 3
    refute File.exists?(checkout)
    assert trash_entries(state) == []
    [entry] = trash_entries(private_state)
    retained = Path.join(entry, "workspace")
    assert File.read!(Path.join(retained, "render/output")) == :binary.copy("x", 128_000)
    assert File.read!(Path.join(retained, "draft/output")) == :binary.copy("x", 32_000)

    old_stamp = System.os_time(:millisecond) - :timer.hours(24 * 8)
    expired = Regex.replace(~r/-\d{13}-/, entry, "-#{old_stamp}-")
    File.rename!(entry, expired)

    assert :ok = Trash.sweep(nil)
    refute File.exists?(expired)
    assert File.read!(Path.join(shared, "keep")) == "shared render"
  end

  test "cap counts hard links once across checkouts and prunes the largest untracked directory first", %{test_root: root, state_dir: state} do
    configure!(root)
    first = checkout!(root, "BIG")
    second = checkout!(root, "SMALL")
    mark_ignored_outputs(first)
    mark_ignored_outputs(second)
    write_output!(first, "render", 512_000)
    write_output!(second, "render", 128_000)
    File.ln!(Path.join(first, "render/output"), Path.join(second, "render/link"))

    for checkout <- [first, second] do
      assert {:ok, [^checkout]} = Remove.remove(checkout, nil, terminal?: true)
    end

    [old, new] = trash_entries(state)
    assert Path.basename(old) =~ "BIG-"
    assert Path.basename(new) =~ "SMALL-"
    cap = disk_bytes(Path.dirname(old)) + 8192
    configure!(root, "  retention_bytes: #{cap}\n")
    assert :ok = Trash.sweep(nil)

    assert File.exists?(Path.join(old, "workspace/render/output"))
    assert File.exists?(Path.join(new, "workspace/render/link"))

    configure!(root, "  retention_bytes: #{cap - 65_536}\n")
    assert :ok = Trash.sweep(nil)
    # SMALL's output directory is larger when measured independently.
    refute File.exists?(Path.join(new, "workspace/render"))
    assert File.exists?(Path.join(old, "workspace/render/output"))
    assert File.exists?(Path.join(new, "workspace/README.md"))
  end

  test "trash sweeps expired Executor thread uploads through retained workspace entries", %{test_root: root, state_dir: state} do
    configure!(root)
    media_root = Path.join(Aiur.Config.workspace_root(), ".aiur/executor-thread-media")
    File.mkdir_p!(media_root)
    File.chmod!(media_root, 0o700)
    upload_id = "upl_aaaaaaaaaaaaaaaaaaaaaaaa"
    attachment_id = "med_0123456789abcdef01234567"
    media_path = Path.join(media_root, upload_id <> ".bin")

    metadata = %{
      "upload_id" => upload_id,
      "attachment_id" => attachment_id,
      "path" => media_path,
      "byte_size" => 4,
      "created_at" => System.system_time(:millisecond) - :timer.hours(24 * 8)
    }

    File.write!(media_path, "clip")
    File.write!(Path.join(media_root, upload_id <> ".json"), Jason.encode!(metadata))
    File.write!(Path.join(media_root, attachment_id <> ".json"), Jason.encode!(metadata))

    fresh_upload_id = "upl_bbbbbbbbbbbbbbbbbbbbbbbb"
    fresh_attachment_id = "med_fedcba9876543210fedcba98"
    fresh_path = Path.join(media_root, fresh_upload_id <> ".bin")

    fresh_metadata = %{
      metadata
      | "upload_id" => fresh_upload_id,
        "attachment_id" => fresh_attachment_id,
        "path" => fresh_path,
        "created_at" => System.system_time(:millisecond) - :timer.hours(24)
    }

    File.write!(fresh_path, "fresh")
    File.write!(Path.join(media_root, fresh_upload_id <> ".json"), Jason.encode!(fresh_metadata))
    File.write!(Path.join(media_root, fresh_attachment_id <> ".json"), Jason.encode!(fresh_metadata))

    assert :ok = Trash.sweep(nil)
    refute File.exists?(media_path)
    refute File.exists?(Path.join(media_root, upload_id <> ".json"))
    refute File.exists?(Path.join(media_root, attachment_id <> ".json"))
    [entry] = trash_entries(state)
    assert Path.basename(entry) =~ "executor-thread-media-"
    assert File.exists?(Path.join(entry, "workspace/" <> Path.basename(media_path)))
    assert File.read!(fresh_path) == "fresh"
    assert File.exists?(Path.join(media_root, fresh_upload_id <> ".json"))
    assert File.exists?(Path.join(media_root, fresh_attachment_id <> ".json"))
  end

  test "thread media retention moves the oldest unexpired upload over the byte cap", %{test_root: root, state_dir: state} do
    configure!(root, "  retention_bytes: 55000\n")
    media_root = Path.join(Aiur.Config.workspace_root(), ".aiur/executor-thread-media")
    File.mkdir_p!(media_root)
    File.chmod!(media_root, 0o700)
    now = System.system_time(:millisecond)

    for {upload_id, attachment_id, created_at} <- [
          {"upl_cccccccccccccccccccccccc", "med_aaaaaaaaaaaaaaaaaaaaaaaa", now - 2_000},
          {"upl_dddddddddddddddddddddddd", "med_bbbbbbbbbbbbbbbbbbbbbbbb", now - 1_000}
        ] do
      media_path = Path.join(media_root, upload_id <> ".bin")

      metadata = %{
        "upload_id" => upload_id,
        "attachment_id" => attachment_id,
        "path" => media_path,
        "byte_size" => 30_000,
        "created_at" => created_at
      }

      File.write!(media_path, :binary.copy("x", 30_000))
      File.write!(Path.join(media_root, upload_id <> ".json"), Jason.encode!(metadata))
      File.write!(Path.join(media_root, attachment_id <> ".json"), Jason.encode!(metadata))
    end

    assert :ok = Trash.sweep(nil)

    old_upload_id = "upl_cccccccccccccccccccccccc"
    old_attachment_id = "med_aaaaaaaaaaaaaaaaaaaaaaaa"
    fresh_upload_id = "upl_dddddddddddddddddddddddd"
    fresh_attachment_id = "med_bbbbbbbbbbbbbbbbbbbbbbbb"
    refute File.exists?(Path.join(media_root, old_upload_id <> ".bin"))
    refute File.exists?(Path.join(media_root, old_upload_id <> ".json"))
    refute File.exists?(Path.join(media_root, old_attachment_id <> ".json"))
    assert File.exists?(Path.join(media_root, fresh_upload_id <> ".bin"))
    assert File.exists?(Path.join(media_root, fresh_upload_id <> ".json"))
    assert File.exists?(Path.join(media_root, fresh_attachment_id <> ".json"))

    [entry] = trash_entries(state)
    assert byte_size(File.read!(Path.join(entry, "workspace/" <> old_upload_id <> ".bin"))) == 30_000
  end

  test "auxiliary retention moves data into the shared workspace trash hold", %{test_root: root, state_dir: state} do
    configure!(root)
    logs_root = Path.join(root, "logs")
    candidate = Path.join(logs_root, "old-session")
    File.mkdir_p!(candidate)
    File.write!(Path.join(candidate, "session.log"), "retained bytes")

    assert :ok = Trash.retain_auxiliary(candidate, logs_root, nil)
    refute File.exists?(candidate)

    [entry] = trash_entries(state)
    assert File.read!(Path.join(entry, "workspace/session.log")) == "retained bytes"
    assert {:ok, %{"candidates" => []}} = Trash.report(nil)

    assert :ok = Trash.sweep(nil)
    assert File.read!(Path.join(entry, "workspace/session.log")) == "retained bytes"
  end

  test "persistent links reject traversal, checkout targets and existing content", %{test_root: root} do
    for paths <- [%{"../escape" => "/srv/media"}, %{"a" => "relative"}, %{"a" => "/srv/media", "a/b" => "/srv/media"}] do
      refute Workspace.changeset(%Workspace{}, %{"persistent_paths" => paths}).valid?
    end

    checkout = checkout!(root, "COLLISION")
    configure!(root, "  persistent_paths: {media: #{checkout}}\n")
    assert {:error, {:trash_command_failed, 1, message}} = Trash.install_links(checkout, nil)
    assert message =~ "outside the workspace"
    refute File.exists?(Path.join(checkout, "media"))

    configure!(root, "  persistent_paths: {README.md: #{Path.join(root, "library")}}\n")
    File.mkdir!(Path.join(root, "library"))
    assert {:error, {:trash_command_failed, 1, message}} = Trash.install_links(checkout, nil)
    assert message =~ "would replace existing content"
    assert File.read!(Path.join(checkout, "README.md")) == "initial\n"
  end

  @tag :real_proc
  test "SSH cleanup moves the workspace to trash on the worker host", %{test_root: root, state_dir: state} do
    configure!(root)
    checkout = checkout!(root, "REMOTE")
    mark_ignored_outputs(checkout)
    write_output!(checkout, "render", 16_384)
    home = Path.join(root, "worker-home")
    mock_ssh_host!(root, home)

    assert {:ok, [^checkout]} = Remove.remove(checkout, "fake-worker", terminal?: true)
    refute File.exists?(checkout)
    assert trash_entries(state) == []
    [entry] = trash_entries(Path.join(home, ".aiur"))
    assert File.read!(Path.join(entry, "workspace/render/output")) == :binary.copy("x", 16_384)
  end

  defp mock_ssh_host!(root, home) do
    bin = Path.join(root, "bin")
    File.mkdir_p!(bin)
    File.mkdir_p!(home)

    File.write!(Path.join(bin, "getent"), """
    #!/bin/sh
    printf '%s\n' #{Aiur.Shell.escape("worker:x:1:1:Worker:#{home}:/bin/bash")}
    """)

    File.write!(Path.join(bin, "ssh"), """
    #!/bin/sh
    for last do :; done
    exec env -u AIUR_BUILD_GATE_DIR BASH_ENV=/dev/null ENV=/dev/null HOME=/dev/null ZDOTDIR=/dev/null bash -c "$last"
    """)

    for executable <- ["getent", "ssh"], do: File.chmod!(Path.join(bin, executable), 0o700)
    previous = System.fetch_env!("PATH")
    System.put_env("PATH", bin <> ":" <> previous)
    on_exit(fn -> System.put_env("PATH", previous) end)
  end

  defp install_test_scope!(private_state) do
    previous = Map.take(System.get_env(), ["AIUR_DEV_TEST_STATE_DIR", "AIUR_DEV_TEST_TICKET_IDS"])
    System.put_env(%{"AIUR_DEV_TEST_STATE_DIR" => private_state, "AIUR_DEV_TEST_TICKET_IDS" => "7481"})

    on_exit(fn ->
      System.delete_env("AIUR_DEV_TEST_STATE_DIR")
      System.delete_env("AIUR_DEV_TEST_TICKET_IDS")
      System.put_env(previous)
    end)
  end

  defp checkout!(root, ticket), do: clone_at!(root, Path.join([root, "workspaces", ticket]))

  defp configure!(root, workspace_settings \\ "") do
    file = Workflow.workflow_file_path()
    write_workflow_file!(file, tracker_kind: "memory", workspace_root: Path.join(root, "workspaces"))
    config = String.replace(File.read!(file), ~r/^workspace:\n/m, "workspace:\n" <> workspace_settings)
    write_workflow_file_atomic!(file, config)
    assert :ok = Aiur.WorkflowStore.force_reload()
  end

  defp write_output!(checkout, name, size) do
    directory = Path.join(checkout, name)
    File.mkdir!(directory)
    File.write!(Path.join(directory, "output"), :binary.copy("x", size))
  end

  defp mark_ignored_outputs(checkout), do: File.write!(Path.join(checkout, ".git/info/exclude"), "render/\n")

  defp disk_bytes(path) do
    {line, 0} = System.cmd("du", ["-sk", path])
    [kb | _] = String.split(line)
    String.to_integer(kb) * 1024
  end

  defp trash_entries(state), do: state |> Path.join("trash/*/*") |> Path.wildcard() |> Enum.sort()
end
