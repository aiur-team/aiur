defmodule Aiur.Codex.HandshakeTest do
  use ExUnit.Case, async: true

  import Aiur.TestSupport, only: [receive_barrier: 1]
  import ExUnit.CaptureLog

  alias Aiur.Codex.{Frames, Handshake, TurnOverrides}
  alias Aiur.Issue

  @policies %{approval_policy: "never", thread_sandbox: "read-only"}

  describe "resume_outcome/2" do
    test "classifies resumed, fresh, and fallback outcomes" do
      assert Handshake.resume_outcome({:ok, "thr_1"}, "thr_1") == {:resumed, "thr_1"}
      assert Handshake.resume_outcome({:ok, "thr_2"}, "thr_1") == {:fresh, "thr_2"}
      assert Handshake.resume_outcome({:error, :response_timeout}, "thr_1") == {:fallback, :response_timeout}
    end
  end

  describe "parse_thread_response/1" do
    test "extracts valid thread ids, rejects invalid payloads, and passes through errors" do
      assert Handshake.parse_thread_response({:ok, %{"thread" => %{"id" => "thr"}}}) == {:ok, "thr"}

      assert Handshake.parse_thread_response({:ok, %{"thread" => %{"name" => "missing"}}}) ==
               {:error, {:invalid_thread_payload, %{"name" => "missing"}}}

      assert Handshake.parse_thread_response({:error, :response_timeout}) == {:error, :response_timeout}
    end
  end

  describe "read_rate_limits/1" do
    test "requests and returns account rate-limit windows" do
      port =
        script_port("""
        while IFS= read -r line; do
          case "$line" in
            *'\"id\":4'*) printf '%s\\n' '{"id":4,"result":{"rateLimits":{"primary":{"usedPercent":100,"resetsAt":123}}}}'; exit 0 ;;
          esac
        done
        """)

      assert {:ok, %{"rateLimits" => %{"primary" => %{"usedPercent" => 100, "resetsAt" => 123}}}} = Handshake.read_rate_limits(port)
    end

    test "returns an error for a malformed account response" do
      port =
        script_port("""
        while IFS= read -r line; do
          case "$line" in
            *'\"id\":4'*) printf '%s\\n' '{"id":4,"result":{"unexpected":true}}'; exit 0 ;;
          esac
        done
        """)

      assert {:error, {:invalid_rate_limits_payload, %{"unexpected" => true}}} = Handshake.read_rate_limits(port)
    end

    test "quarantines valid late rate-limit responses" do
      secret = "person@example.test credential=super-secret"
      release_file = Path.join(System.tmp_dir!(), "handshake-#{System.unique_integer([:positive])}.release")
      on_exit(fn -> Aiur.TestCleanup.rm_rf!(release_file) end)

      port =
        script_port("""
        while IFS= read -r line; do
          case "$line" in
            *'\"id\":4'*)
              while [ ! -e '#{release_file}' ]; do sleep 0.01; done
              printf '%s\\n' '{"id":4,"result":{"rateLimits":{"primary":{"usedPercent":100},"email":"#{secret}","capabilityUrl":"https://example.test/#{secret}"}}}' ;;
            *'\"id\":5'*) printf '%s\\n' '{"id":5,"result":{"account":{"type":"chatgpt"}}}'; exit 0 ;;
          esac
        done
        """)

      test_pid = self()

      handler = fn payload ->
        send(test_pid, {:late_rate_limit_payload, payload})
        :handled
      end

      assert {:error, :response_timeout} = Handshake.read_rate_limits(port)
      File.write!(release_file, "continue")

      log =
        capture_log(fn ->
          assert {:ok, %{auth_mode: "chatgpt"}} = Handshake.read_account(port, on_notification: handler)
        end)

      refute_receive {:late_rate_limit_payload, _payload}, 100
      refute log =~ secret
    end

    test "quarantines malformed late rate-limit stream output" do
      secret = "person@example.test credential=super-secret"
      release_file = Path.join(System.tmp_dir!(), "handshake-#{System.unique_integer([:positive])}.release")
      on_exit(fn -> Aiur.TestCleanup.rm_rf!(release_file) end)

      port =
        script_port("""
        while IFS= read -r line; do
          case "$line" in
            *'\"id\":4'*)
              while [ ! -e '#{release_file}' ]; do sleep 0.01; done
              printf '%s\\n' '{"id":4,"result": malformed rate-limit=#{secret}' ;;
            *'\"id\":5'*) printf '%s\\n' '{"id":5,"result":{"account":{"type":"chatgpt"}}}'; exit 0 ;;
          esac
        done
        """)

      test_pid = self()

      handler = fn payload ->
        send(test_pid, {:late_rate_limit_payload, payload})
        :handled
      end

      assert {:error, :response_timeout} = Handshake.read_rate_limits(port)
      File.write!(release_file, "continue")

      log =
        capture_log(fn ->
          assert {:ok, %{auth_mode: "chatgpt"}} = Handshake.read_account(port, on_notification: handler)
        end)

      refute_receive {:late_rate_limit_payload, _payload}, 100
      refute log =~ secret
    end
  end

  describe "trusted account/read startup protocol" do
    test "reads an already-authenticated binding from the real account/read frame" do
      port =
        script_port("""
        while IFS= read -r line; do
          case "$line" in
            *'"id":1'*) printf '%s\\n' '{"id":1,"result":{"codexHome":"/home/codex"}}' ;;
            *'"method":"thread/start"'*) printf '%s\\n' '{"id":2,"result":{"thread":{"id":"thread-1"}}}' ;;
            *'"id":5'*) printf '%s\\n' '{"id":5,"result":{"requiresOpenaiAuth":true,"account":{"type":"chatgpt","email":"person@example.test","planType":"plus"}}}'; exit 0 ;;
          esac
        done
        """)

      assert {:ok, "thread-1", false, true, nil} = Handshake.establish_with_rate_limits(port, "/ws", @policies, nil)

      assert {:ok, %{auth_mode: "chatgpt"}} = Handshake.read_account(port)
    end

    test "reduces account/read before its response can cross the Handshake boundary" do
      raw_identity = "person@example.test credential=super-secret"

      port =
        script_port("""
        while IFS= read -r line; do
          case "$line" in
            *'"id":5'*)
              printf '%s\\n' 'error account=#{raw_identity}'
              printf '%s\\n' '{"id":5,"result":{"requiresOpenaiAuth":true,"account":{"type":"chatgpt","email":"#{raw_identity}","planType":"plus"}}}'
              exit 0 ;;
          esac
        done
        """)

      log = capture_log(fn -> assert {:ok, %{auth_mode: "chatgpt"}} = Handshake.read_account(port) end)

      refute log =~ raw_identity
      assert log =~ "Codex sensitive response stream output redacted"
    end

    test "quarantines a valid account/read response that arrives after its timeout" do
      raw_identity = "person@example.test credential=super-secret"

      port =
        script_port("""
        while IFS= read -r line; do
          case "$line" in
            *'"id":5'*)
              sleep 1.1
              late_response='{"id":5,"result":{"requiresOpenaiAuth":true,"account":{"type":"chatgpt","email":"'
              late_response="${late_response}#{raw_identity}"
              late_response="${late_response}"'","planType":"plus"}}}'
              printf '%s\\n' "$late_response" ;;
            *'"id":4'*)
              printf '%s\\n' '{"id":4,"result":{"rateLimits":{"primary":{"usedPercent":100}}}}'
              exit 0 ;;
          esac
        done
        """)

      test_pid = self()

      handler = fn payload ->
        send(test_pid, {:late_account_payload, payload})
        :handled
      end

      assert {:error, :account_read_failed} = Handshake.read_account(port)

      log =
        capture_log(fn ->
          assert {:ok, %{"rateLimits" => %{"primary" => %{"usedPercent" => 100}}}} =
                   Handshake.read_rate_limits(port, on_notification: handler)
        end)

      refute_receive {:late_account_payload, _payload}, 100
      refute log =~ raw_identity
    end

    test "quarantines malformed late account/read stream output instead of logging it" do
      raw_identity = "person@example.test credential=super-secret"

      port =
        script_port("""
        while IFS= read -r line; do
          case "$line" in
            *'"id":5'*)
              sleep 1.1
              printf '%s\\n' '{"id":5,"result": malformed delayed account=#{raw_identity}' ;;
            *'"id":4'*)
              printf '%s\\n' '{"id":4,"result":{"rateLimits":{"primary":{"usedPercent":100}}}}'
              exit 0 ;;
          esac
        done
        """)

      test_pid = self()

      handler = fn payload ->
        send(test_pid, {:late_account_payload, payload})
        :handled
      end

      assert {:error, :account_read_failed} = Handshake.read_account(port)

      log =
        capture_log(fn ->
          assert {:ok, %{"rateLimits" => %{"primary" => %{"usedPercent" => 100}}}} =
                   Handshake.read_rate_limits(port, on_notification: handler)
        end)

      refute_receive {:late_account_payload, _payload}, 100
      refute log =~ raw_identity
    end

    test "routes trusted notifications that arrive while thread startup waits" do
      port =
        script_port("""
        while IFS= read -r line; do
          case "$line" in
            *'"id":2'*)
              printf '%s\\n' '{"method":"account/updated","params":{"authMode":"chatgpt","email":"person@example.test"}}'
              printf '%s\\n' '{"id":2,"result":{"thread":{"id":"thread-1"}}}'
              exit 0 ;;
          esac
        done
        """)

      test_pid = self()

      handler = fn %{"method" => method} ->
        send(test_pid, {:startup_lifecycle, method})
        :handled
      end

      assert {:ok, "thread-1"} =
               Handshake.send_thread_init(port, Frames.thread_init_frame(nil, "/ws", @policies), on_notification: handler)

      assert_receive {:startup_lifecycle, "account/updated"}, 2_000
    end

    test "routes trusted notifications that arrive while turn startup waits" do
      port =
        script_port("""
        while IFS= read -r line; do
          case "$line" in
            *'"id":3'*)
              printf '%s\\n' '{"method":"account/updated","params":{"authMode":"chatgpt","email":"person@example.test"}}'
              printf '%s\\n' '{"id":3,"result":{"turn":{"id":"turn-1"}}}'
              exit 0 ;;
          esac
        done
        """)

      test_pid = self()

      handler = fn %{"method" => method} ->
        send(test_pid, {:turn_lifecycle, method})
        :handled
      end

      session = %{
        port: port,
        thread_id: "thread-1",
        workspace: "/ws",
        approval_policy: "never",
        turn_sandbox_policy: %{},
        account_generation_notification_handler: handler
      }

      assert {:ok, "turn-1"} = Handshake.start_turn(session, "prompt", %{identifier: "DASH-018", title: "test"})
      assert_receive {:turn_lifecycle, "account/updated"}, 2_000
    end
  end

  describe "per-turn effort" do
    @describetag :tmp_dir

    # A fidelity ladder raises one ticket from a cheap mock pass to a full
    # build on the same thread; the raised effort must reach the next turn
    # instead of the effort the thread started with (#7947).
    test "a model:<effort> label changed between two turns reaches the second turn/start", %{tmp_dir: tmp_dir} do
      frames_path = Path.join(tmp_dir, "frames.jsonl")

      port =
        script_port("""
        n=0
        while IFS= read -r line; do
          printf '%s\\n' "$line" >> '#{frames_path}'
          n=$((n+1))
          printf '%s\\n' "{\\"id\\":3,\\"result\\":{\\"turn\\":{\\"id\\":\\"turn-$n\\"}}}"
        done
        """)

      session = %{port: port, thread_id: "thread-1", workspace: "/ws", approval_policy: "never", turn_sandbox_policy: %{}, effort: "low"}
      issue = %Issue{identifier: "OGM-1", title: "Mock then build", labels: ["model:low"]}

      assert {:ok, "turn-1"} = Handshake.start_turn(session, "mock it", issue)
      assert {:ok, "turn-2"} = Handshake.start_turn(session, "build it", %{issue | labels: ["model:xhigh"]})
      Port.close(port)

      assert [first, second] = frames_path |> File.read!() |> String.split("\n", trim: true) |> Enum.map(&Jason.decode!/1)
      assert first["params"]["effort"] == "low"
      assert second["method"] == "turn/start"
      assert second["params"]["effort"] == "xhigh"
      refute Map.has_key?(second["params"], "model")
    end

    test "a ticket with no effort sends no override, so the thread keeps its effort" do
      assert TurnOverrides.params(%{}, %Issue{identifier: "OGM-1", labels: []}) == %{}
    end
  end

  describe "closed-port degradation" do
    test "start_turn/3 returns port_closed" do
      port = open_cat_port()
      true = Port.close(port)

      session = %{
        port: port,
        thread_id: "thread-1",
        workspace: "/ws",
        approval_policy: "never",
        turn_sandbox_policy: %{}
      }

      assert {:error, :port_closed} =
               Handshake.start_turn(session, "queued follow-up", %{
                 identifier: "DASH-018",
                 title: "test"
               })
    end

    test "send_thread_init/2 returns port_closed" do
      port = open_cat_port()
      true = Port.close(port)

      assert {:error, :port_closed} =
               Handshake.send_thread_init(port, Frames.thread_init_frame("thr_1", "/ws", @policies))
    end

    test "send_initialize/1 returns port_closed" do
      port = open_cat_port()
      true = Port.close(port)

      assert {:error, :port_closed} = Handshake.send_initialize(port)
    end
  end

  test "establish/4 treats a different resumed thread id as a clean start" do
    port =
      script_port("""
      while IFS= read -r line; do
        case "$line" in
          *'\"id\":1'*) printf '%s\\n' '{"id":1,"result":{"ok":true}}' ;;
          *'\"method\":\"thread/resume\"'*) printf '%s\\n' '{"id":2,"result":{"thread":{"id":"fresh-thread"}}}'; exit 0 ;;
        esac
      done
      """)

    assert {:ok, "fresh-thread", false} = Handshake.establish(port, "/ws", @policies, "stale-thread")
  end

  test "establish_with_rate_limits/4 enables the probe for a Codex initialize response" do
    port =
      script_port("""
      while IFS= read -r line; do
        case "$line" in
          *'\"id\":1'*) printf '%s\\n' '{"id":1,"result":{"codexHome":"/home/codex","platformFamily":"unix","platformOs":"linux","userAgent":"codex"}}' ;;
          *'"method":"thread/start"'*) printf '%s\\n' '{"id":2,"result":{"thread":{"id":"thread-1"}}}'; exit 0 ;;
        esac
      done
      """)

    assert {:ok, "thread-1", false, true, nil} = Handshake.establish_with_rate_limits(port, "/ws", @policies, nil)
  end

  test "establish_with_rate_limits/4 reports the tier a resumed thread keeps after fast mode is turned off" do
    port =
      script_port("""
      while IFS= read -r line; do
        case "$line" in
          *'\"id\":1'*) printf '%s\\n' '{"id":1,"result":{"ok":true}}' ;;
          *'"method":"thread/resume"'*) printf '%s\\n' '{"id":2,"result":{"thread":{"id":"fast-thread"},"serviceTier":"priority"}}'; exit 0 ;;
        esac
      done
      """)

    refute Map.has_key?(@policies, :service_tier)
    assert {:ok, "fast-thread", true, false, "priority"} = Handshake.establish_with_rate_limits(port, "/ws", @policies, "fast-thread")
  end

  defp open_cat_port do
    Port.open({:spawn_executable, String.to_charlist(System.find_executable("cat"))}, [
      :binary,
      :exit_status
    ])
  end

  defp script_port(command) do
    port =
      Port.open({:spawn_executable, String.to_charlist(System.find_executable("bash"))}, [
        :binary,
        :exit_status,
        :stderr_to_stdout,
        args: [~c"-lc", String.to_charlist("printf 'handshake-fixture-ready\\n'; " <> command)],
        line: 64_000
      ])

    receive_barrier({^port, {:data, {:eol, "handshake-fixture-ready"}}})
    port
  end
end
