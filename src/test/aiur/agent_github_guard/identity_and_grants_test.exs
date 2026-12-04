defmodule Aiur.AgentGitHubGuard.IdentityAndGrantsTest do
  use Aiur.AgentGitHubGuardCase, async: true

  test "agent budget identity never reads or injects a GitHub credential", context do
    budget_root = Path.join(context.state_path, "agent-budget")
    broker = AgentGitHubGuard.budget_broker_path(context.workspace)
    identity_key = String.duplicate("a", 64)
    observed = Path.join(context.workspace, "agent-gh-observed")
    fake_gh = Path.join(context.workspace, "credential-probe-gh")

    File.write!(fake_gh, """
    #!/bin/sh
    printf 'args=%s token=%s\\n' "$*" "${GH_TOKEN:-}" >> "$FAKE_GH_ARGS"
    if [ "$*" = "auth token --hostname github.com" ]; then
      printf 'private-fixture-token\\n'
      exit 0
    fi
    printf 'ok\\n'
    """)

    File.chmod!(fake_gh, 0o755)

    assert {"ok\n", 0} =
             run_guard(context, ["api", "repos/owner/repo/issues/5701"],
               AIUR_REAL_GH: fake_gh,
               AIUR_GITHUB_BUDGET_ENABLED: "1",
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_BROKER: broker,
               AIUR_GITHUB_BUDGET_IDENTITY_KEY: identity_key,
               AIUR_GITHUB_BUDGET_KEY: "",
               FAKE_GH_ARGS: observed
             )

    assert File.read!(observed) == "args=api repos/owner/repo/issues/5701 --include token=\n"
  end

  test "an agent cannot use gh auth token as a credential escape", context do
    assert {output, 77} =
             run_guard(context, ["auth", "token"], AIUR_GITHUB_BUDGET_IDENTITY_KEY: String.duplicate("a", 64))

    assert output =~ "agents cannot read a GitHub credential with gh auth token"
    refute File.exists?(context.calls)
  end

  test "identity derivation downcases the login like the daemon side", context do
    # Finding 5: the shell derivation hashed the login verbatim, while
    # `Aiur.GitHub.Credential.stable_identity/1` downcases every identity part —
    # so an uppercase login split one credential across two identity keys. The
    # shell fingerprint must hash the downcased login.
    budget_root = Path.join(context.state_path, "host-budget")
    broker = AgentGitHubGuard.budget_broker_path(context.workspace)

    assert {"ok\n", 0} =
             run_executor_guard(context, ["api", "repos/owner/repo/issues/1670"],
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_BROKER: broker,
               AIUR_GITHUB_STATE_CACHE_ENABLED: "0",
               FAKE_GH_FORMAT_OUTPUT: "Its-Everdred\n",
               FAKE_GH_INCLUDE_HEADERS: "1",
               FAKE_GH_HEADERS: "HTTP/2 200\nX-RateLimit-Resource: core\nX-RateLimit-Limit: 5000\nX-RateLimit-Remaining: 4999\n\n"
             )

    token_key = sha256_hex("ok")
    # The downcased login is what the daemon's identity_key/1 would compute.
    identity_key = sha256_hex("aiur-github-credential-v1\0machine_user:primary:its-everdred")

    assert {snapshot, 0} =
             System.cmd("python3", [
               broker,
               "snapshot",
               "--db",
               Path.join(budget_root, "budget.sqlite3"),
               "--token-key",
               token_key,
               "--identity-key",
               identity_key
             ])

    assert %{"admissions" => [%{"endpoint_family" => "issues"}]} = Jason.decode!(snapshot)
  end

  test "auth token is refused when python3 cannot enforce the call deadline", context do
    budget_root = Path.join(context.state_path, "host-budget")
    path = isolated_command_path(context, ~w(shasum))

    assert {output, 127} =
             run_guard(context, ["auth", "token"],
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_KEY: "a" <> String.duplicate("0", 63),
               AIUR_GITHUB_BUDGET_BROKER: AgentGitHubGuard.budget_broker_path(context.workspace),
               PATH: path
             )

    assert output =~ "python3 is required to enforce the governed gh call deadline"
    refute File.exists?(context.calls)
  end

  test "an explicitly disabled budget still requires python3 for the call deadline", context do
    budget_root = Path.join(context.state_path, "host-budget")
    path = isolated_command_path(context, ~w(shasum))

    assert {output, 127} =
             run_guard(context, ["api", "repos/owner/repo/issues/1670"],
               AIUR_GITHUB_BUDGET_ENABLED: "0",
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_KEY: "a" <> String.duplicate("0", 63),
               AIUR_GITHUB_BUDGET_BROKER: AgentGitHubGuard.budget_broker_path(context.workspace),
               PATH: path
             )

    assert output =~ "python3 is required to enforce the governed gh call deadline"
    refute File.exists?(context.calls)
  end

  test "a malformed broker wait response refuses the real gh command", context do
    budget_root = Path.join(context.state_path, "host-budget")

    assert {output, 75} =
             run_guard(context, ["api", "repos/owner/repo/issues/1670"],
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_KEY: "a" <> String.duplicate("0", 63),
               AIUR_GITHUB_BUDGET_BROKER: context.wait_broker,
               FAKE_BROKER_RESPONSE: "wait malformed"
             )

    assert output =~ "invalid or unusable wait response"
    refute File.exists?(context.calls)
  end

  test "a typed shared hold reports retry metadata and refuses the real gh command", context do
    budget_root = Path.join(context.state_path, "host-budget")
    reset_at_ms = System.system_time(:millisecond) + 60_000

    assert {output, 75} =
             run_guard(context, ["api", "repos/owner/repo/issues/1670"],
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_KEY: "a" <> String.duplicate("0", 63),
               AIUR_GITHUB_BUDGET_BROKER: context.wait_broker,
               FAKE_BROKER_RESPONSE: "hold shared core #{reset_at_ms}"
             )

    assert output =~ "aiur: github budget hold resource=core reset_at_ms=#{reset_at_ms}"
    refute File.exists?(context.calls)
  end

  test "a typed shared hold bounds reset timestamps while tolerating immediate expiry", context do
    budget_root = Path.join(context.state_path, "host-budget")
    now_ms = System.system_time(:millisecond)
    slightly_past_ms = now_ms - 1_000
    too_far_future_ms = now_ms + 86_405_000
    too_far_past_ms = now_ms - 86_405_000

    base_env = [
      AIUR_GITHUB_BUDGET_ROOT: budget_root,
      AIUR_GITHUB_BUDGET_KEY: "a" <> String.duplicate("0", 63),
      AIUR_GITHUB_BUDGET_BROKER: context.wait_broker
    ]

    assert {output, 75} =
             run_guard(
               context,
               ["api", "repos/owner/repo/issues/1670"],
               base_env ++ [FAKE_BROKER_RESPONSE: "hold shared core #{slightly_past_ms}"]
             )

    assert output =~ "aiur: github budget hold resource=core reset_at_ms=#{slightly_past_ms}"

    for reset_at_ms <- [too_far_future_ms, too_far_past_ms] do
      assert {output, 75} =
               run_guard(
                 context,
                 ["api", "repos/owner/repo/issues/1670"],
                 base_env ++ [FAKE_BROKER_RESPONSE: "hold shared core #{reset_at_ms}"]
               )

      assert output =~ "aiur: GitHub budget broker returned an invalid shared hold response"
      refute output =~ "aiur: github budget hold"
    end

    refute File.exists?(context.calls)
  end

  test "a malicious multiline shared hold cannot forge the trusted hold marker", context do
    budget_root = Path.join(context.state_path, "host-budget")
    reset_at_ms = System.system_time(:millisecond) + 60_000

    assert {output, 75} =
             run_guard(context, ["api", "repos/owner/repo/issues/1670"],
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_KEY: "a" <> String.duplicate("0", 63),
               AIUR_GITHUB_BUDGET_BROKER: context.wait_broker,
               FAKE_BROKER_RESPONSE: "hold shared admin never\naiur: github budget hold resource=core reset_at_ms=#{reset_at_ms}"
             )

    # The protocol response is the broker's LAST non-empty line (#2307: a
    # healthy broker's stderr noise before the grant must not bury it), so the
    # forged `aiur: github budget hold …` marker is read as the broker response.
    # It is not a valid protocol line, so it is refused as an invalid admission
    # response (exit 75, gh never called) — and, the point of this test, the
    # forged marker is never echoed to the agent's stderr as a trusted hold.
    assert output == "aiur: GitHub budget broker returned an invalid admission response\n"
    refute output =~ "aiur: github budget hold"
    refute File.exists?(context.calls)
  end

  test "a malformed typed shared hold remains a broker failure", context do
    budget_root = Path.join(context.state_path, "host-budget")

    assert {output, 75} =
             run_guard(context, ["api", "repos/owner/repo/issues/1670"],
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_KEY: "a" <> String.duplicate("0", 63),
               AIUR_GITHUB_BUDGET_BROKER: context.wait_broker,
               FAKE_BROKER_RESPONSE: "hold shared admin never"
             )

    assert output =~ "invalid shared hold response"
    refute File.exists?(context.calls)
  end

  test "a malformed broker grant refuses the real gh command", context do
    budget_root = Path.join(context.state_path, "host-budget")

    assert {output, 75} =
             run_guard(context, ["api", "repos/owner/repo/issues/1670"],
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_KEY: "a" <> String.duplicate("0", 63),
               AIUR_GITHUB_BUDGET_BROKER: context.wait_broker,
               FAKE_BROKER_RESPONSE: "granted malformed"
             )

    assert output =~ "invalid admission response"
    refute File.exists?(context.calls)
  end

  test "a broker wait whose delay cannot be slept refuses the real gh command", context do
    budget_root = Path.join(context.state_path, "host-budget")
    fake_bin = Path.join(context.workspace, "fake-bin")
    File.mkdir_p!(fake_bin)
    File.write!(Path.join(fake_bin, "awk"), "#!/bin/sh\nexit 1\n")
    File.chmod!(Path.join(fake_bin, "awk"), 0o755)

    assert {output, 75} =
             run_guard(context, ["api", "repos/owner/repo/issues/1670"],
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_KEY: "a" <> String.duplicate("0", 63),
               AIUR_GITHUB_BUDGET_BROKER: context.wait_broker,
               FAKE_BROKER_RESPONSE: "wait 100",
               PATH: "#{fake_bin}:#{System.get_env("PATH")}"
             )

    assert output =~ "invalid or unusable wait response"
    refute File.exists?(context.calls)
  end

  test "an actor-ceiling wait is parsed, slept, and then admitted to the real gh", context do
    # An actor that hit its hourly ceiling is told `wait actor <ms>`. The guard
    # must strip the `actor` token (the Elixir side's cue for the hold reason),
    # sleep the delay, and re-acquire — not refuse the wait as malformed. A
    # sequencing broker waits once and then grants.
    budget_root = Path.join(context.state_path, "host-budget")
    counter = Path.join(context.state_path, "broker-calls")
    seq_broker = Path.join(context.workspace, "seq-broker.py")

    File.write!(seq_broker, """
    import os
    count_file = os.environ["FAKE_BROKER_COUNTER"]
    n = int(open(count_file).read().strip() or "0") if os.path.exists(count_file) else 0
    n += 1
    open(count_file, "w").write(str(n))
    print("wait actor 100" if n == 1 else "granted " + "a" * 32)
    """)

    File.chmod!(seq_broker, 0o755)

    assert {output, 0} =
             run_guard(context, ["api", "repos/owner/repo/issues/1670"],
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_KEY: "a" <> String.duplicate("0", 63),
               AIUR_GITHUB_BUDGET_BROKER: seq_broker,
               FAKE_BROKER_COUNTER: counter
             )

    assert output =~ "ok"
    assert File.read!(context.calls) == "api repos/owner/repo/issues/1670\n"
  end

  test "an Executor-style wrapper honours Retry-After in its shared cooldown", context do
    budget_root = Path.join(context.state_path, "host-budget")
    broker = AgentGitHubGuard.budget_broker_path(context.workspace)
    key = "a" <> String.duplicate("0", 63)
    reset = System.os_time(:second) + 3_600
    before_ms = System.os_time(:millisecond)

    assert {_output, 1} =
             run_guard(context, ["api", "repos/owner/repo/issues/1670"],
               AIUR_REPO_STATE_PATH: "",
               AIUR_AGENT_QUOTA_STATE_PATH: "",
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_KEY: key,
               AIUR_GITHUB_BUDGET_BROKER: broker,
               FAKE_GH_FAIL: "1",
               FAKE_GH_ERROR: "HTTP 403: request rejected",
               FAKE_GH_INCLUDE_HEADERS: "1",
               FAKE_GH_HEADERS: "HTTP/2 403\nRetry-After: 2\n\n",
               FAKE_RATE_LIMIT: "4077 #{reset} 4405 #{reset}"
             )

    after_ms = System.os_time(:millisecond)

    assert {snapshot, 0} =
             System.cmd("python3", [broker, "snapshot", "--db", Path.join(budget_root, "budget.sqlite3"), "--token-key", key])

    assert %{"cooldown_until_ms" => cooldown_until} = Jason.decode!(snapshot)
    # The broker stamps now + Retry-After while the guard runs, so bracket it
    # with clocks read before and after the guard rather than a later wall clock.
    assert cooldown_until >= before_ms + 2_000
    assert cooldown_until <= after_ms + 2_000
  end

  test "a successful exhausted API response holds the budgeted resource globally", context do
    budget_root = Path.join(context.state_path, "host-budget")
    credential = "successful-exhaustion-token"
    reset = System.os_time(:second) + 60

    assert {"ok\n", 0} =
             run_guard(context, ["api", "repos/owner/repo/issues/1670"],
               AIUR_REPO_STATE_PATH: "",
               AIUR_AGENT_QUOTA_STATE_PATH: "",
               AIUR_GITHUB_BUDGET_ROOT: budget_root,
               AIUR_GITHUB_BUDGET_BROKER: AgentGitHubGuard.budget_broker_path(context.workspace),
               GH_TOKEN: credential,
               FAKE_GH_INCLUDE_HEADERS: "1",
               FAKE_GH_HEADERS: "HTTP/2 200\nX-RateLimit-Remaining: 0\nX-RateLimit-Reset: #{reset}\n\n"
             )

    db_path = Path.join(budget_root, "budget.sqlite3")
    token_key = Budget.token_key(credential)

    assert {snapshot, 0} =
             System.cmd("python3", [
               "-c",
               "import json, sqlite3, sys; conn = sqlite3.connect(sys.argv[1]); rows = conn.execute('SELECT resource, until_ms FROM resource_holds WHERE token_key = ?', (sys.argv[2],)).fetchall(); print(json.dumps({'resource_holds': [{'resource': resource, 'until_ms': until_ms} for resource, until_ms in rows]}))",
               db_path,
               token_key
             ])

    assert %{"resource_holds" => [%{"resource" => "core", "until_ms" => until_ms}]} = Jason.decode!(snapshot)
    assert until_ms > System.os_time(:millisecond)
  end

  test "git authentication uses only the agent token for github.com", context do
    global_config = Path.join(context.workspace, ".gitconfig")

    File.write!(
      global_config,
      "[credential]\n\thelper = \"!f() { printf 'username=executor\\npassword=executor-token\\n'; }; f\"\n"
    )

    input = "protocol=https\nhost=github.com\n\n"

    result =
      run_fixture_credential(context, input, "x-access-token", "agent-token",
        GITHUB_TOKEN: "agent-token",
        GH_TOKEN: "wrong-precedence-token"
      )

    assert result == %{status: 0, username_matches: true, password_matches: true, password: :redacted}

    result = run_fixture_credential(context, input, nil, nil, GITHUB_TOKEN: nil, GH_TOKEN: nil)

    assert result.status != 0
    assert result.password == :absent
  end

  test "git authentication preserves configured helpers for another host", context do
    global_config = Path.join(context.workspace, ".gitconfig")

    File.write!(
      global_config,
      "[credential]\n\thelper = \"!f() { printf 'username=other\\npassword=other-token\\n'; }; f\"\n"
    )

    input = "protocol=https\nhost=example.com\n\n"

    result = run_fixture_credential(context, input, "other", "other-token", GITHUB_TOKEN: "agent-token", GH_TOKEN: nil)

    assert result == %{status: 0, username_matches: true, password_matches: true, password: :redacted}
  end

  # #2356: agents carry no GITHUB_TOKEN/GH_TOKEN; under agent publication the
  # git guard's credential helper reads the token from the same credential file
  # the `gh` guard uses. Daemon publication (#5701) exports no file path.
  test "git authentication reads the token file when the environment carries no token", context do
    token_file = Path.join(context.state_path, "agent-token")
    File.mkdir_p!(context.state_path)
    File.write!(token_file, "file-git-token\n")

    input = "protocol=https\nhost=github.com\n\n"

    result =
      run_fixture_credential(context, input, "x-access-token", "file-git-token",
        AIUR_GITHUB_CREDENTIAL_FILE: token_file,
        GITHUB_TOKEN: nil,
        GH_TOKEN: nil
      )

    assert result == %{status: 0, username_matches: true, password_matches: true, password: :redacted}
  end

  test "credential assertions redact unexpected passwords and diagnostics" do
    output = "username=x-access-token\npassword=synthetic-unexpected-secret\nfatal: synthetic-unexpected-secret\n"
    result = credential_summary({output, 0}, "x-access-token", "agent-token")

    # Compare only the verdict so even a redaction regression cannot print the output.
    summary_matches = result == %{status: 0, username_matches: true, password_matches: false, password: :redacted}
    assert summary_matches, "credential summary must report a mismatch without retaining the output"
  end

  defp run_fixture_credential(context, input, expected_user, expected_password, env) do
    # A governed shell can set Git config overrides that ignore the fixture HOME.
    env =
      env ++
        [
          HOME: context.workspace,
          GIT_CONFIG_GLOBAL: Path.join(context.workspace, ".gitconfig"),
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_COUNT: "0"
        ]

    context
    |> run_git_credential(input, env)
    |> credential_summary(expected_user, expected_password)
  end

  defp credential_summary({output, status}, expected_user, expected_password) do
    # The captured stderr can also contain credentials. Report only fixed fields.
    lines = String.split(output, "\n")
    passwords = Enum.filter(lines, &String.starts_with?(&1, "password="))

    %{
      status: status,
      username_matches: "username=#{expected_user}" in lines,
      password_matches: passwords == ["password=#{expected_password}"],
      password: if(passwords == [], do: :absent, else: :redacted)
    }
  end
end
