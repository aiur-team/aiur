defmodule Aiur.Gateway.HelloRecoveryAlertTest do
  use Aiur.TestSupport

  alias Aiur.{AlertFeed, Alerts}
  alias Aiur.Gateway.Liveness

  test "hello recovery clears the offline attention without an OS default sound" do
    root = Aiur.TestSupport.tmp_root!("aiur-gateway-alert")
    File.mkdir_p!(root)
    sound = Path.join(root, "default.wav")
    File.write!(sound, "")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    Aiur.TestSupport.put_runtime_state_dir!(root)

    write_workflow_file!(Workflow.workflow_file_path(), alerts_use_os_default_sounds: true, alerts_sound_dir: root)
    topic = "system.gateway.nuc.offline"
    player = fn path -> send(self(), {:played_sound, path}) end

    assert :ok = Alerts.emit_system(topic, message: "NUC unreachable", needs_attention: true, player: player)
    assert_received {:played_sound, ^sound}
    assert AlertFeed.condition_state(topic) == :firing

    opts = [
      source: :hello,
      task_supervisor: start_supervised!(Task.Supervisor),
      registry_fun: fn -> {:ok, %{instances: %{"nuc" => %{"url" => "https://nuc.example", "gateway_id" => "nuc-id"}}}} end,
      identity_fun: fn -> %{gateway_id: "pc-id"} end,
      hello_fun: fn "https://nuc.example" -> {:ok, %{"gateway_id" => "nuc-id"}} end,
      threshold_ms: 180_000,
      emit: fn name, event -> Alerts.emit_system(name, Keyword.put(event, :player, player)) end
    ]

    Liveness.tick(%{alerted: nil, opts: opts, last_seen: %{}})

    assert AlertFeed.condition_state(topic) == :resolved
    refute_received {:played_sound, _}
  end
end
