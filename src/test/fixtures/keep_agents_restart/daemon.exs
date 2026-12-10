root = System.fetch_env!("KEEP_AGENTS_ROOT")
launcher_env = Map.new(System.get_env(), fn {key, value} -> {key, value} end)
config = Config.Reader.read!("config/config.exs", env: :test, target: :host)
Application.put_all_env(config)
for {key, value} <- launcher_env, do: System.put_env(key, value)

for {key, leaf} <- [
      runtime_state_dir: "runtime",
      machine_state_dir: "machine",
      executor_state_dir: "executor",
      decision_state_dir: "decisions",
      repo_base_root: "repos",
      github_budget_dir: "budget",
      host_guard_bin_dir: "host/bin"
    ] do
  Application.put_env(:aiur, key, Path.join(root, leaf))
end

Application.put_env(:aiur, :log_file, Path.join(root, "daemon.log"))
Application.put_env(:aiur, :no_dashboard, true)
Application.put_env(:aiur, :cpu_pressure_source_override, fn -> {:ok, "some avg10=0.00 avg60=0.00 avg300=0.00 total=0\n"} end)
Application.put_env(:aiur, :orchestrator_initial_poll?, true)
Application.put_env(:aiur, :process_reaper_registrations, true)
workflow = Path.join(root, "workflow.yaml")
Application.put_env(:aiur, :workflow_file_path, workflow)
count = if System.get_env("AIUR_RELEASE_KEEPER_PROOF"), do: 5, else: 4
issues = for id <- 1..count, do: %Aiur.Issue{id: to_string(id), identifier: to_string(id), title: "Handoff #{id}", state: "todo", selected_backend: "codex"}
Application.put_env(:aiur, :memory_tracker_issues, issues)
Application.put_env(:aiur, :memory_tracker_recipient, self())

{:ok, event_socket} = :gen_udp.open(0, [:binary, {:ifaddr, {:local, <<>>}}])
endpoint = File.read!(Path.join(root, "endpoint"))

Application.put_env(:aiur, :run_telemetry_lifecycle_recorder, fn kind, attrs, _opts ->
  File.write!(Path.join(root, "lifecycle.ndjson"), Jason.encode!(%{kind: kind, attributes: attrs}) <> "\n", [:append])

  if attrs.event == "dispatch" do
    :ok = :gen_udp.send(event_socket, {:local, endpoint}, 0, Jason.encode!(%{event: "dispatch", ticket: attrs.ticket, timestamp_ms: System.system_time(:millisecond)}))
  end

  :ok
end)

case Application.ensure_all_started(:aiur) do
  {:ok, _} -> :ok
  error -> raise "boot failed: #{inspect(error)}"
end

File.write!(Path.join(root, "booted"), System.pid())

loop = fn loop ->
  receive do
    event ->
      File.write!(Path.join(root, "tracker.log"), inspect(event) <> "\n", [:append])
      loop.(loop)
  end
end

loop.(loop)
