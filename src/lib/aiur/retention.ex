defmodule Aiur.Retention do
  @moduledoc "Reports and applies workspace and auxiliary data retention."

  alias Aiur.Config
  alias Aiur.Retention.{Catalog, ClosedTickets, Hook, Policy}
  alias Aiur.Workspace.Trash

  @spec report(keyword()) :: {:ok, map()} | {:error, term()}
  def report(opts \\ []) do
    settings = Keyword.get_lazy(opts, :settings, &Config.settings!/0)

    with {:ok, report} <- Catalog.report(opts),
         {:ok, report} <- with_candidates(report, settings, opts),
         {:ok, extension} <- Hook.run(settings.retention.hook, :report, policy_document(settings.retention)) do
      {:ok, Map.put(report, :extension, extension)}
    end
  end

  @spec apply(keyword()) :: {:ok, map()} | {:error, term()}
  def apply(opts \\ []) do
    settings = Keyword.get_lazy(opts, :settings, &Config.settings!/0)

    if settings.retention.enabled and settings.retention.mode == "apply" do
      with {:ok, report} <- report(opts),
           :ok <- check_apply(opts),
           :ok <- retain_auxiliary_candidates(report.candidates, settings, opts),
           :ok <- ClosedTickets.apply(report.candidates, opts),
           :ok <- check_apply(opts),
           :ok <- sweep_workspace_trash(opts),
           :ok <- check_apply(opts),
           {:ok, extension} <- Hook.run(settings.retention.hook, :apply, policy_document(settings.retention)) do
        {:ok, Map.put(report, :extension, extension)}
      end
    else
      report(opts)
    end
  end

  defp policy_document(retention), do: Map.from_struct(retention)

  defp retain_auxiliary_candidates(candidates, settings, opts) do
    retainer = fn path, root, host -> retain_auxiliary(path, root, host, opts) end
    prewarm_enabled? = Keyword.get(opts, :prewarm_enabled?, settings.prewarm.enabled)
    host = Keyword.get(opts, :host)

    Enum.reduce_while(candidates, :ok, fn candidate, :ok ->
      case candidate do
        %{path: path, rule: :session_logs} ->
          retain_if_safe(Policy.auxiliary_candidate_safe?(:session_logs, path, opts), path, Policy.logs_root(opts), host, retainer)

        %{path: path, rule: :prewarm_base} ->
          prewarm_opts = Keyword.put(opts, :prewarm_enabled?, prewarm_enabled?)
          retain_if_safe(Policy.auxiliary_candidate_safe?(:prewarm_base, path, prewarm_opts), path, Policy.prewarm_root(opts), host, retainer)

        _ ->
          :ok
      end
      |> case do
        :ok -> {:cont, :ok}
        {:error, _reason} = error -> {:halt, error}
      end
    end)
  end

  defp check_apply(opts) do
    permitted? = Keyword.get(opts, :apply_allowed?, fn -> true end)
    if permitted?.(), do: :ok, else: {:error, :retention_stopped}
  end

  defp retain_auxiliary(path, root, host, opts) do
    retainer = Keyword.get(opts, :retain_auxiliary_fun, &Trash.retain_auxiliary/3)
    with :ok <- check_apply(opts), do: retainer.(path, root, host)
  end

  defp retain_if_safe(true, path, root, host, retainer) do
    case retainer.(path, root, host) do
      :ok -> :ok
      {:error, reason} -> {:error, {:retention_candidate_failed, path, reason}}
      other -> {:error, {:unexpected_retention_result, path, other}}
    end
  end

  defp retain_if_safe(false, _path, _root, _host, _retainer), do: :ok

  defp sweep_workspace_trash(opts) do
    case opts[:sweep_trash_fun] do
      nil -> Trash.sweep(opts[:host], fn -> check_apply(opts) == :ok end)
      sweeper -> sweeper.(opts[:host])
    end
  end

  defp with_candidates(report, settings, opts) do
    now = Keyword.get(opts, :now, DateTime.utc_now())

    with {:ok, auxiliary} <-
           Policy.auxiliary_candidates(
             Keyword.merge(opts,
               now: now,
               log_days: settings.retention.log_days,
               prewarm_days: settings.retention.prewarm_days,
               prewarm_enabled?: settings.prewarm.enabled
             )
           ) do
      {:ok, Policy.report(report.candidates ++ auxiliary ++ ClosedTickets.candidates(settings, opts))}
    end
  end
end
