defmodule Aiur.Executor.ThreadMediaTest do
  use ExUnit.Case, async: true

  alias Aiur.Executor.ThreadMedia

  test "uploads validate Commands.Media types and sends expose paths without returning them in media" do
    root = Aiur.TestSupport.tmp_root!("executor-thread-media")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    File.mkdir_p!(root)
    source = Path.join(root, "capture.png")
    upload_root = Path.join(root, "stored")
    File.write!(source, "png fixture")

    assert {:ok, %{upload_id: upload_id, kind: "image", mime_type: "image/png", byte_size: 11}} =
             ThreadMedia.upload(%{path: source, content_type: "image/png", filename: "../capture.png"}, root: upload_root)

    assert {:ok, %{body: body, attachments: [media]}} =
             ThreadMedia.prepare([%{"upload_id" => upload_id, "alt_text" => "A screenshot", "caption" => "Before"}], root: upload_root)

    assert body =~ Path.join(upload_root, upload_id <> ".bin")
    refute media |> Jason.encode!() |> String.contains?(upload_root)
    assert %{"kind" => "image", "mime_type" => "image/png", "attachment_id" => attachment_id} = media
    assert {:ok, _item} = ThreadMedia.find(attachment_id, root: upload_root)
    assert {"hello", [^attachment_id]} = ThreadMedia.strip_markers("hello" <> body)
  end

  test "rejects unsupported media and unknown upload ids" do
    root = Aiur.TestSupport.tmp_root!("executor-thread-media-invalid")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    File.mkdir_p!(root)
    source = Path.join(root, "file.txt")
    File.write!(source, "not media")

    assert {:error, :unsupported_attachment_type} =
             ThreadMedia.upload(%{path: source, content_type: "text/plain", filename: "file.txt"}, root: Path.join(root, "stored"))

    assert {:error, :attachment_unknown} =
             ThreadMedia.prepare([%{"upload_id" => "upl_aaaaaaaaaaaaaaaaaaaaaaaa"}], root: Path.join(root, "stored"))
  end

  test "bounds media-store commands and reports a timeout" do
    root = Aiur.TestSupport.tmp_root!("executor-thread-media-timeout")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    runner = fn _command, _args, _opts -> {:error, {:command_timeout, "node", [], 1}} end

    assert {:error, :media_store_timeout} =
             ThreadMedia.prepare([], root: root, timeout_ms: 1, command_fun: runner)
  end

  test "attachment lookup reads the index directly without scanning the upload directory" do
    path = Application.app_dir(:aiur, "priv/executor_thread/media_storage.test.mjs")
    {output, status} = System.cmd("node", ["--test", path], stderr_to_stdout: true)
    assert status == 0, output
    assert output =~ "find reads only the metadata file keyed by attachment id"
  end
end
