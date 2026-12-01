defmodule Aiur.Optimizer do
  @moduledoc "Runs the read-only optimizer through the scheduled-start path."

  alias Aiur.{JsonStore, Optimizer.Approvals, Optimizer.Inputs, PathSafety, Project}

  @spec start(map(), keyword()) :: {:ok, %{report: Path.t()}} | {:error, term()}
  def start(%{"id" => id, "occurrence" => [cadence, slot]}, opts \\ []) do
    with {:ok, state_dir} <- Keyword.get_lazy(opts, :state_dir, &Project.state_dir/0) do
      request = %{"id" => id, "cadence" => cadence, "slot" => slot}
      run(Path.join(state_dir, "optimizer"), request, opts)
    end
  catch
    :exit, _reason -> {:error, :optimizer_dependency_unavailable}
  end

  defp run(root, %{"id" => id} = request, opts) do
    pending = Path.join([root, "runs", String.replace_prefix(id, "aiur-trigger:", "") <> ".json"])
    path = Path.join(root, "reports.json")

    with {:ok, %{"project" => _, "report" => %{"id" => _}, "recommendations" => recommendations} = run} when is_list(recommendations) <-
           load_or_analyze(pending, root, request, opts),
         :ok <- publish_report(path, run),
         {:ok, recommendations} <- Approvals.submit(run, opts),
         :ok <- JsonStore.write(pending, Map.put(run, "recommendations", recommendations), mode: 0o600) do
      {:ok, %{report: path}}
    else
      {:ok, _invalid} -> {:error, :invalid_optimizer_run}
      {:error, _reason} = error -> error
    end
  end

  defp load_or_analyze(path, root, request, opts) do
    with {:ok, nil} <- JsonStore.read(path),
         {:ok, shipments} <- JsonStore.read(Path.join(root, "shipments.json"), %{}),
         {:ok, input} <- Inputs.build(root, request, shipments, opts),
         {:ok, run} <- analyze(input),
         :ok <- JsonStore.write(path, run, mode: 0o600) do
      {:ok, run}
    end
  end

  defp analyze(input) do
    script = Application.app_dir(:aiur, "priv/optimizer/analyze.mts")

    with node when is_binary(node) <- System.find_executable("node"),
         {:ok, script} <- PathSafety.canonicalize(script) do
      run_worker(node, script, input)
    else
      nil -> {:error, :node_unavailable}
      {:error, _reason} -> {:error, :optimizer_script_unavailable}
    end
  end

  defp run_worker(node, script, input) do
    case System.cmd(node, ["--permission" | read_permissions(script, input)] ++ [script, Jason.encode!(input)], stderr_to_stdout: true) do
      {output, 0} -> Jason.decode(output)
      {_output, code} -> {:error, {:optimizer_exit, code}}
    end
  rescue
    _error in [ArgumentError, ErlangError] -> {:error, :optimizer_unavailable}
  end

  defp read_permissions(script, input), do: Enum.map([script, Path.dirname(script) | Inputs.files(input)], &("--allow-fs-read=" <> &1))

  defp publish_report(path, %{"project" => project, "report" => report}) do
    case JsonStore.read(path, %{"reports" => []}) do
      {:ok, %{"reports" => reports}} when is_list(reports) ->
        reports = [report | Enum.reject(reports, &(&1["id"] == report["id"]))] |> Enum.sort_by(&{&1["window"]["to"], &1["id"]})
        JsonStore.write(path, %{"project" => project, "reports" => reports}, mode: 0o600)

      {:ok, _invalid} ->
        {:error, :invalid_optimizer_reports}

      {:error, _reason} = error ->
        error
    end
  end
end
