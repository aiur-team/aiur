defmodule Mix.Tasks.Compile.NativePolicies do
  use Mix.Task.Compiler

  @moduledoc "Builds the native policies bundled in the OTP release."

  @policies [
    {"lib/aiur/agent_environment/user_slice.rs", "agent-user-slice"},
    {"lib/aiur/commands/delivery_policy.rs", "command-delivery-policy"},
    {"lib/aiur/gateway/placement_policy.rs", "gateway-placement-policy"},
    {"lib/aiur/gateway/fleet_share_policy.rs", "fleet-share-policy"},
    {"lib/aiur/gateway/reconcile_policy.rs", "gateway-reconcile-policy"},
    {"lib/aiur/retention/policy.rs", "retention-policy"},
    {"native/experiment_availability.rs", "experiment-availability", ["native/experiment_availability/history.rs"]},
    {"native/executor_health.rs", "executor-health"},
    {"native/flake_policy.rs", "flake-policy"},
    {"native/local_merge_queue.rs", "local-merge-queue"},
    {"native/local_merge_policy.rs", "local-merge-policy"},
    {"native/webhook_replay.rs", "webhook-replay"}
  ]

  @impl Mix.Task.Compiler
  def run(_args) do
    results = Enum.map(@policies, &compile_policy/1)
    if :ok in results, do: {:ok, []}, else: {:noop, []}
  end

  defp compile_policy({relative_source, executable}), do: compile_policy({relative_source, executable, []})

  defp compile_policy({relative_source, executable, modules}) do
    target = Path.join([Mix.Project.app_path(), "priv", executable])
    root = Path.dirname(Mix.Project.project_file())
    source = Path.expand(relative_source, root)
    contents = [File.read!(source) | Enum.map(modules, &File.read!(Path.expand(&1, root)))]
    digest = Base.encode16(:crypto.hash(:sha256, contents))

    if File.regular?(target) and File.read(target <> ".sha256") == {:ok, digest} do
      :noop
    else
      compile(target, source, digest)
    end
  end

  defp compile(target, source, digest) do
    File.mkdir_p!(Path.dirname(target))
    temporary = target <> ".#{System.pid()}.tmp"
    rustc = System.get_env("RUSTC") || System.find_executable("rustc") || Mix.raise("Native policies require rustc on PATH; see src/README.md")

    try do
      case System.cmd(rustc, ["--edition=2021", "-O", "-C", "strip=symbols", source, "-o", temporary], stderr_to_stdout: true) do
        {_, 0} ->
          File.chmod!(temporary, 0o755)
          File.rename!(temporary, target)
          File.write!(target <> ".sha256", digest)
          :ok

        {output, _status} ->
          Mix.raise("Native policy compilation failed for #{Path.basename(source)}:\n#{output}")
      end
    after
      _ = File.rm(temporary)
    end
  end
end
