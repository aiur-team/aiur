defmodule Aiur.Optimizer.Inputs do
  @moduledoc false

  alias Aiur.{AlertLedger, Executor.StatePaths, Experiments, JsonStore, LaunchStateAdoption, Optimizer.Approvals, Project.Context, RunTelemetry, Workflow}
  alias Aiur.RunTelemetry.Summaries

  @spec build(Path.t(), map(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def build(root, request, shipments, opts) when is_map(shipments) do
    {:ok,
     %{
       request: request,
       project: Keyword.get_lazy(opts, :project, &Summaries.repo_url/0),
       sources: Keyword.get_lazy(opts, :sources, fn -> sources(Path.dirname(root)) end),
       followups: followups(root, shipments, opts)
     }}
  end

  def build(_root, _request, _shipments, _opts), do: {:error, :invalid_optimizer_shipments}

  @spec files(map()) :: [Path.t()]
  def files(%{sources: sources}), do: sources |> Map.values() |> List.flatten() |> Enum.uniq()

  defp sources(root) do
    %{
      telemetry: telemetry_files(),
      alerts: [AlertLedger.path(log_roots: [root])],
      overlap: [StatePaths.wakes_path()],
      timeline: [Path.join(Summaries.analytics_dir(), "repo-timeline.ndjson")],
      flakes: [Path.join(root, "landing-watch.json")],
      meta: meta_files()
    }
  end

  # Machine-wide worker samples are not attributed to a project in projects mode.
  defp telemetry_files do
    if Context.current_id() do
      []
    else
      current = RunTelemetry.telemetry_file()
      instance = System.get_env("AIUR_INSTANCE_KEY")

      LaunchStateAdoption.legacy_log_dirs()
      |> Enum.filter(&(Path.dirname(current) == &1 or owned_launch?(&1, instance)))
      |> Enum.flat_map(&Path.wildcard(Path.join(&1, "telemetry.ndjson*")))
      |> Enum.uniq()
    end
  end

  defp owned_launch?(_log, nil), do: false

  defp owned_launch?(log, instance) do
    case File.read(Path.join(Path.dirname(log), ".aiur-owner")) do
      {:ok, owner} -> List.first(String.split(owner, "\n", parts: 2)) == instance
      {:error, _reason} -> false
    end
  end

  defp meta_files do
    repo = Workflow.workflow_file_path() |> Path.dirname() |> Path.dirname()
    Path.wildcard(Path.join(repo, "docs/meta/*/*.md"))
  end

  defp followups(_root, shipments, _opts) when map_size(shipments) == 0, do: []

  defp followups(root, shipments, opts) do
    root
    |> Path.join("runs/*.json")
    |> Path.wildcard()
    |> Enum.flat_map(&measurements(&1, shipments, opts))
  end

  defp measurements(path, shipments, opts) do
    case JsonStore.read(path) do
      {:ok, %{"recommendations" => recommendations}} -> Enum.flat_map(recommendations, &measurement(&1, shipments, opts))
      _unavailable -> []
    end
  end

  defp measurement(recommendation, shipments, opts) do
    with id when is_binary(id) <- recommendation["command_id"],
         %{"shipped_at" => shipped_at} = shipment when is_binary(shipped_at) <- shipments[id],
         {:ok, deployed, 0} <- DateTime.from_iso8601(shipped_at),
         approval when is_binary(approval) <- Approvals.approval_time(id, opts),
         {:ok, approved, 0} <- DateTime.from_iso8601(approval),
         true <- DateTime.compare(deployed, approved) in [:eq, :gt] do
      [Map.merge(recommendation, %{"shipped_at" => DateTime.to_iso8601(deployed), "experiment" => experiment(shipment)})]
    else
      _unconfirmed -> []
    end
  end

  defp experiment(%{"experiment_id" => id, "experiment_metric" => metric}) do
    with true <- is_binary(metric),
         {:ok, %{"metrics" => %{^metric => result}}} <- Experiments.read_result(id) do
      effect = get_in(result, ["effects", result["primary_effect"]])
      %{id: id, metric: metric, status: result["status"], direction: result["direction"], effect: effect}
    else
      _pending -> nil
    end
  end

  defp experiment(_shipment), do: nil
end
