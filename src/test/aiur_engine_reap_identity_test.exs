defmodule AiurEngineReapIdentityTest do
  use ExUnit.Case, async: true

  @engine Path.expand("../../packaging/npm/aiur-cli/libexec/aiur-engine.sh", __DIR__)

  test "pidfile reaping only signals the original agent and its descendants" do
    script = ~S"""
    ps() {
      if [ "$1" = -p ]; then printf 'codex app-server\n'; return; fi
      [ "$*" = "-o lstart= -o sess= -p $6" ] && [ "$LC_ALL/$TZ" = C/UTC ] || return 1
      case "$6" in
        2147480001) printf ' Sun Nov 29 00:00:00 2026  71\n' ;;
        2147480002|2147480003) printf ' Sun Nov 29 00:00:01 2026  71\n' ;;
        *) return 1 ;;
      esac
    }
    pgrep() {
      if [ "$*" = "-P 2147480001" ]; then printf '2147480003\n'; fi
    }
    kill() {
      [ "$1" != -0 ] || return 1
      printf '%s %s\n' "$1" "$2"
    }
    reap_aiur_agents "" /dev/stdin <<'PIDFILE'
    pid-v2 2147480001 ps:Sun:Nov:29:00:00:00:2026:71 codex
    pid-v2 2147480002 ps:Sun:Nov:29:00:00:00:2026:71 codex
    pid 2147480002 codex
    pid-v2 2147480004 ps:Sun:Nov:29:00:00:00:2026:71 codex
    pane %5
    PIDFILE
    """

    {out, 0} = System.cmd("bash", ["-c", ~s(source "$1"\n) <> script, "--", @engine], stderr_to_stdout: true)
    assert String.split(out, "\n", trim: true) == ["-TERM 2147480001", "-TERM 2147480003", "-KILL 2147480001", "-KILL 2147480003"]
  end
end
