defmodule Aiur.Orchestrator.DispatchPolicy.DesignSource do
  @moduledoc "Checks approved design sources without blocking the dispatch loop."
  use GenServer
  require Logger

  alias Aiur.{Alerts, Config, Project, RepoBase, Shell}
  alias Aiur.Config.Schema.Dispatch
  alias Aiur.Orchestrator.DispatchPolicy.DesignGate
  alias Aiur.Project.Context
  alias Aiur.RepoBase.Clone
  alias Aiur.Workspace.WipPreservation.Command

  @ttl_ms 60_000
  @timeout_ms 10_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, Project.carry(opts), name: Project.via(__MODULE__))

  @spec decision(Aiur.Issue.t()) :: :dispatch | {:skip, {:design_source, String.t()}}
  def decision(issue) do
    with true <- DesignGate.approved?(issue),
         {:ok, settings} <- Config.settings(),
         command when is_binary(command) and command != "" <- Dispatch.command(settings) do
      check(issue, command, settings)
    else
      _ -> :dispatch
    end
  end

  defp check(issue, command, settings) do
    repo = issue_repo(issue) || get_in(settings, [Access.key(:tracker), Access.key(:github), Access.key(:repo)])
    url = Clone.clone_url()
    path = if is_binary(url), do: RepoBase.base_path(url)

    revision =
      case RepoBase.design_gate_snapshot() do
        {:ready, _path, head} -> head
        _ -> nil
      end

    key = {issue.id, issue.identifier, issue.description, Enum.sort(issue.labels || []), command, repo, path, revision}
    GenServer.call(Project.whereis(__MODULE__), {:check, key}, 50)
  rescue
    error ->
      alert("Design source check unavailable: #{Exception.message(error)}")
      :dispatch
  catch
    :exit, reason ->
      alert("Design source check unavailable: #{inspect(reason)}")
      :dispatch
  end

  defp issue_repo(%{tracker_identity: %{owner: owner, repository: repo}}) when is_binary(owner) and is_binary(repo), do: owner <> "/" <> repo
  defp issue_repo(_issue), do: nil

  @impl true
  def init(opts) do
    Project.adopt(opts)
    {:ok, %{entries: %{}, project: opts[:project], runner: Keyword.get(opts, :runner, &run/1)}}
  end

  @impl true
  def handle_call({:check, key}, _from, state) do
    now = System.monotonic_time(:millisecond)

    case state.entries[key] do
      {:done, result, expires} when expires > now ->
        {:reply, result, state}

      {:pending, _pid, _ref} ->
        {:reply, {:skip, {:design_source, "Checking design source"}}, state}

      _ ->
        parent = self()
        {pid, ref} = spawn_monitor(fn -> run_and_send(parent, key, state.project, state.runner) end)
        entries = state.entries |> Enum.reject(fn {_key, value} -> expired?(value, now) end) |> Map.new() |> Map.put(key, {:pending, pid, ref})
        {:reply, {:skip, {:design_source, "Checking design source"}}, %{state | entries: entries}}
    end
  end

  defp expired?({:done, _result, expires}, now), do: expires <= now
  defp expired?(_value, _now), do: false

  @impl true
  def handle_info({:result, key, pid, result}, state) do
    case state.entries[key] do
      {:pending, ^pid, ref} ->
        Process.demonitor(ref, [:flush])
        entries = store_result(state.entries, key, result)
        {:noreply, %{state | entries: entries}}

      _ ->
        {:noreply, state}
    end
  end

  def handle_info({:DOWN, ref, :process, _pid, reason}, state) do
    case Enum.find(state.entries, fn {_key, value} -> match?({:pending, _, ^ref}, value) end) do
      {key, _} ->
        alert("Design source check crashed: #{inspect(reason)}")
        entries = Map.put(state.entries, key, {:done, :dispatch, System.monotonic_time(:millisecond) + @ttl_ms})
        {:noreply, %{state | entries: entries}}

      nil ->
        {:noreply, state}
    end
  end

  defp store_result(entries, key, {:checked, head, result}) do
    resolved = put_elem(key, 7, head)
    entries |> Map.delete(key) |> Map.put_new(resolved, {:done, result, System.monotonic_time(:millisecond) + @ttl_ms})
  end

  defp store_result(entries, key, result), do: Map.put(entries, key, {:done, result, System.monotonic_time(:millisecond) + @ttl_ms})

  defp run_and_send(parent, key, project, runner) do
    if project, do: Context.put(project)
    result = runner.(key)
    send(parent, {:result, key, self(), result})
  rescue
    error ->
      alert("Design source check failed to start: #{Exception.message(error)}")
      send(parent, {:result, key, self(), :dispatch})
  end

  @doc false
  @spec evaluate(tuple(), function(), function()) :: :dispatch | {:skip, {:design_source, String.t()}}
  def evaluate(key, runner \\ &Command.run/3, alert_fun \\ &alert/1) do
    run(key, runner, alert_fun)
  end

  defp run(key) do
    if not Config.prewarm_enabled?(), do: RepoBase.refresh_async()
    run_fresh(key, System.monotonic_time(:millisecond) + @timeout_ms)
  end

  defp run_fresh(key, deadline) do
    case await_base(elem(key, 6), deadline) do
      {:ok, path, head} ->
        result = evaluate(put_elem(key, 6, path))
        if RepoBase.design_gate_snapshot() == {:ready, path, head}, do: {:checked, head, result}, else: run_fresh(key, deadline)

      {:error, reason} ->
        fail_open("Design source checkout unavailable: #{inspect(reason)}", &alert/1)
    end
  end

  defp await_base(nil, _deadline), do: {:error, :missing_repository}

  defp await_base(expected, deadline) do
    if System.monotonic_time(:millisecond) >= deadline do
      {:error, :timeout}
    else
      case RepoBase.design_gate_snapshot() do
        {:ready, ^expected, head} when is_binary(head) ->
          validate_base(expected, head)

        _ ->
          wait_for_base(expected, deadline)
      end
    end
  end

  defp validate_base(path, head), do: if(File.dir?(Path.join(path, ".git")), do: {:ok, path, head}, else: {:error, :missing_checkout})

  defp wait_for_base(expected, deadline) do
    receive do
    after
      100 -> await_base(expected, deadline)
    end
  end

  defp run({_id, ticket, _body, _labels, command, repo, path, _revision}, runner, alert_fun) when is_binary(repo) and is_binary(path) do
    script = command |> String.replace("{ticket}", Shell.escape(ticket)) |> String.replace("{repo}", Shell.escape(repo))
    program = Application.app_dir(:aiur, "priv/design-source.ts")

    case runner.("node", ["--no-warnings", "--experimental-strip-types", program, path, script], timeout_ms: @timeout_ms, stderr_to_stdout: true) do
      {:ok, {output, 0}} -> interpret(Jason.decode(output), alert_fun)
      error -> fail_open("Design source check unavailable: #{inspect(error)}", alert_fun)
    end
  end

  defp run(_key, _runner, alert_fun), do: fail_open("Design source check unavailable: repository checkout or identity missing", alert_fun)

  defp interpret({:ok, %{"kind" => "allow"}}, _alert), do: :dispatch
  defp interpret({:ok, %{"kind" => "hold", "reason" => reason}}, _alert) when is_binary(reason), do: {:skip, {:design_source, reason}}
  defp interpret({:ok, %{"kind" => "unavailable", "reason" => reason}}, alert), do: fail_open("Design source command unavailable: #{reason}", alert)
  defp interpret(_result, alert), do: fail_open("Design source check returned invalid output", alert)

  defp fail_open(message, alert_fun) do
    alert_fun.(message)
    :dispatch
  end

  defp alert(message) do
    Alerts.emit_system("system.design-source-check", message: message, needs_attention: true, severity: "warning")
  rescue
    _ -> Logger.warning(message)
  catch
    :exit, _ -> Logger.warning(message)
  end
end
