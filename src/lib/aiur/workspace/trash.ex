defmodule Aiur.Workspace.Trash do
  @moduledoc "Coordinates terminal checkout retention on the host that owns the workspace."

  require Logger

  alias Aiur.{Config, Shell, TestRunState, Tracker}
  alias Aiur.Workspace.{HostLock, Layout, Remote}
  alias Aiur.Workspace.WipPreservation.Command

  @source_path "priv/workspace_retention/storage.cts"
  @timeout_ms 120_000

  @spec retain(Path.t(), String.t() | nil, String.t(), (-> term()), keyword()) :: {:ok, [Path.t()]} | {:error, term(), String.t()} | {:skipped, term()}
  def retain(workspace, host, ticket, guard, opts \\ []) do
    fields = %{closed_candidate: opts[:closed_candidate]}

    with {:ok, plan} when not is_nil(plan) <- run("prepare", workspace, host, fields),
         :ok <- warn(ticket, plan, host),
         :ok <- recheck_closed_candidate(workspace, opts[:closed_candidate]),
         :ok <- guard.(),
         fields <- Map.put(fields, :plan, Map.take(plan, ~w(root entry device inode))),
         {:ok, destination} when is_binary(destination) <- run("move", workspace, host, fields) do
      {:ok, [workspace]}
    else
      {:ok, nil} ->
        {:ok, []}

      {:error, reason} ->
        Logger.warning("Kept workspace in place after trash failure ticket=#{ticket} host=#{host || "local"} reason=#{inspect(reason, limit: 10, printable_limit: 500)}")
        {:error, {:workspace_trash_failed, reason}, ""}

      skipped ->
        skipped
    end
  end

  @doc "Serializes closed-ticket retention against local workspace ownership."
  @spec retain_closed(Path.t(), String.t(), (-> term()), map()) :: {:ok, [Path.t()]} | {:error, term(), String.t()} | {:error, term()} | {:skipped, term()}
  def retain_closed(workspace, ticket, guard, candidate) do
    with {:ok, lock} <- HostLock.acquire(workspace, ticket) do
      try do
        with :ok <- guard.(), do: retain(workspace, nil, ticket, guard, closed_candidate: candidate)
      after
        HostLock.release(lock)
      end
    end
  end

  @spec closed_candidate(Path.t(), integer()) :: {:ok, map() | nil} | {:error, term()}
  def closed_candidate(workspace, cutoff), do: run("closed_candidate", workspace, nil, %{cutoff: cutoff})

  defp recheck_closed_candidate(_workspace, nil), do: :ok

  defp recheck_closed_candidate(workspace, candidate) do
    case run("closed_candidate", workspace, nil, %{cutoff: candidate.cutoff, closed_candidate: candidate}) do
      {:ok, %{"bytes" => _bytes}} -> :ok
      {:ok, nil} -> {:skipped, :workspace_changed}
      {:error, _reason} = error -> error
    end
  end

  @spec install_links(Path.t(), String.t() | nil) :: :ok | {:error, term()}
  def install_links(workspace, host) do
    case Config.settings!().workspace.persistent_paths do
      paths when map_size(paths) == 0 ->
        :ok

      paths ->
        with {:ok, nil} <- run("links", workspace, host, %{paths: paths}), do: :ok
    end
  end

  @spec sweep(String.t() | nil, (-> boolean())) :: :ok
  def sweep(host, permitted? \\ fn -> true end) do
    :global.trans({{__MODULE__, :sweep, host}, self()}, fn ->
      if permitted?.(), do: sweep_host(host), else: :ok
    end)
  end

  defp sweep_host(host) do
    media_root = if is_nil(host), do: Path.join(Config.workspace_root(), ".aiur/executor-thread-media"), else: nil

    case run("sweep", "", host, %{media_root: media_root}) do
      {:ok, nil} ->
        :ok

      {:error, reason} ->
        Logger.warning("Workspace trash sweep failed host=#{host || "local"} reason=#{inspect(reason, limit: 10, printable_limit: 500)}")
        :ok
    end
  end

  @spec report(String.t() | nil) :: {:ok, map()} | {:error, term()}
  def report(host) do
    case run("report", "", host) do
      {:ok, report} when is_map(report) -> {:ok, report}
      other -> other
    end
  end

  @spec retain_auxiliary(Path.t(), Path.t(), String.t() | nil) :: :ok | {:error, term()}
  def retain_auxiliary(path, allowed_root, host) do
    retain_directory(path, allowed_root, host, false)
  end

  @spec quarantine(Path.t()) :: :ok | {:error, term()}
  def quarantine(workspace) do
    retain_directory(workspace, Path.dirname(workspace), nil, true)
  end

  defp retain_directory(path, allowed_root, host, require_no_git) do
    case run("retain_auxiliary", path, host, %{allowed_root: allowed_root, require_no_git: require_no_git}) do
      {:ok, _entry} -> :ok
      other -> other
    end
  end

  defp warn(ticket, %{"inventoryError" => true} = plan, host), do: post(ticket, plan, host)
  defp warn(_ticket, %{"outputs" => []}, _host), do: :ok
  defp warn(ticket, plan, host), do: post(ticket, plan, host)

  defp post(ticket, plan, host) do
    with {:ok, issue_id} <- warning_issue_id(ticket), do: Tracker.create_comment(issue_id, warning_body(plan, host))
  end

  defp warning_issue_id(ticket) do
    settings = Config.settings!()

    if settings.tracker.kind == "linear" do
      with {:ok, issues} <- Tracker.fetch_issues_by_states(settings.tracker.terminal_states),
           %Aiur.Issue{id: id} <- Enum.find(issues, &(&1.identifier == ticket)) do
        {:ok, id}
      else
        _ -> {:error, :terminal_issue_unavailable}
      end
    else
      {:ok, ticket}
    end
  end

  defp warning_body(plan, host) do
    listing = Enum.map_join(plan["outputs"], "\n", &("#{&1["bytes"]} bytes  " <> escaped_path(&1["path"])))
    location = if host, do: "on the SSH worker", else: "on the daemon host"
    omitted = if plan["omitted"] > 0, do: "\n#{plan["omitted"]} more paths were omitted.\n", else: ""
    failed = if plan["inventoryError"], do: "\nAiur could not list the workspace outputs. Inspect the retained checkout directly.\n", else: ""

    """
    Aiur is moving this closed ticket's checkout to workspace trash #{location}.
    Rescue needed output from trash entry `#{plan["entry"]}/workspace` before #{plan["expires"]}.
    The trash size cap can purge files sooner. The largest untracked directories are pruned first.

    Largest untracked and ignored output paths:

    ````text
    #{listing}
    ````
    #{omitted}#{failed}
    """
  end

  defp escaped_path(path) do
    path
    |> Jason.encode!()
    |> String.replace("`", "\\u0060")
  end

  defp run(action, workspace, host, fields \\ %{}) do
    settings = Config.settings!()
    parent = settings.workspace.root |> Layout.issue_workspace_path("leaf") |> Path.dirname()

    payload =
      Map.merge(
        %{
          repo: Layout.trash_repo_parts(),
          days: settings.workspace.retention_days,
          cap: Integer.to_string(settings.workspace.retention_bytes),
          threshold: settings.workspace.output_warning_bytes
        },
        fields
      )

    with {:ok, scope} <- retention_scope(host),
         {:ok, source} <- File.read(Application.app_dir(:aiur, @source_path)) do
      execute(source, action, Map.merge(payload, scope), workspace, parent, host) |> decode()
    end
  end

  defp retention_scope(host) do
    case TestRunState.scope_root() do
      {:ok, root} when is_nil(host) -> {:ok, %{home: root, test_scope: true}}
      {:ok, _root} -> {:ok, %{test_scope: true}}
      {:error, _reason} = error -> error
      :ordinary when is_nil(host) -> {:ok, %{home: local_state_home()}}
      :ordinary -> {:ok, %{}}
    end
  end

  defp execute(source, action, payload, workspace, parent, nil) do
    Command.run("node", ["-e", source, "--", action, Jason.encode!(payload), workspace, parent], timeout_ms: timeout(action), stderr_to_stdout: true)
  end

  defp execute(source, action, payload, workspace, parent, host) do
    prefix = Enum.map_join(["node", "-e", source, "--", action, Jason.encode!(payload)], " ", &Shell.escape/1)

    script =
      Remote.remote_shell_assign("workspace", workspace) <>
        "\n" <>
        Remote.remote_shell_assign("parent", parent) <>
        "\n" <>
        prefix <> " \"$workspace\" \"$parent\""

    Remote.run_remote_command(host, script, timeout(action))
  end

  defp timeout("sweep"), do: :timer.minutes(30)
  defp timeout(_action), do: @timeout_ms

  defp local_state_home do
    Application.get_env(:aiur, :runtime_state_dir) ||
      Application.get_env(:aiur, :test_run_root) ||
      Path.expand("~/.aiur")
  end

  defp decode({:ok, {output, 0}}) do
    case output |> String.split("\n", trim: true) |> Enum.split(-1) do
      {lines, [json]} ->
        Enum.each(lines, &Logger.warning/1)
        Jason.decode(json)

      {[], []} ->
        {:error, :missing_trash_result}
    end
  end

  defp decode({:ok, {output, status}}), do: {:error, {:trash_command_failed, status, String.slice(output, 0, 500)}}
  defp decode({:error, {:command_timeout, "node", _args, _timeout}}), do: {:error, :trash_command_timeout}
  defp decode({:error, _reason} = error), do: error
end
