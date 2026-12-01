defmodule Aiur.Retention do
  @moduledoc "Retention reports for auxiliary data; workspace trash is managed by Aiur.Workspace.Trash."

  alias Aiur.Config
  alias Aiur.Retention.{Catalog, Hook, Policy}
  alias Aiur.Workspace.Trash

  @spec report(keyword()) :: {:ok, map()} | {:error, term()}
  def report(opts \\ []) do
    settings = Keyword.get(opts, :settings, Config.settings!())

    with {:ok, report} <- Catalog.report(opts),
         {:ok, report} <- with_auxiliary_candidates(report, settings, opts),
         {:ok, extension} <- Hook.run(settings.retention.hook, :report, policy_document(settings.retention)) do
      {:ok, Map.put(report, :extension, extension)}
    end
  end

  @spec apply(keyword()) :: {:ok, map()} | {:error, term()}
  def apply(opts \\ []) do
    settings = Keyword.get(opts, :settings, Config.settings!())

    if settings.retention.enabled and settings.retention.mode == "apply" do
      with {:ok, report} <- report(opts),
           :ok <- retain_auxiliary_candidates(report.candidates, settings, opts),
           :ok <- sweep_workspace_trash(opts),
           {:ok, extension} <- Hook.run(settings.retention.hook, :apply, policy_document(settings.retention)) do
        {:ok, Map.put(report, :extension, extension)}
      end
    else
      report(opts)
    end
  end

  defp policy_document(retention), do: Map.from_struct(retention)

  defp retain_auxiliary_candidates(candidates, settings, opts) do
    retainer = Keyword.get(opts, :retain_auxiliary_fun, &Trash.retain_auxiliary/3)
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

  defp retain_if_safe(true, path, root, host, retainer) do
    case retainer.(path, root, host) do
      :ok -> :ok
      {:error, reason} -> {:error, {:retention_candidate_failed, path, reason}}
      other -> {:error, {:unexpected_retention_result, path, other}}
    end
  end

  defp retain_if_safe(false, _path, _root, _host, _retainer), do: :ok

  defp sweep_workspace_trash(opts) do
    sweeper = Keyword.get(opts, :sweep_trash_fun, &Trash.sweep/1)
    sweeper.(Keyword.get(opts, :host))
  end

  defp with_auxiliary_candidates(report, settings, opts) do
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
      {:ok, Policy.report(report.candidates ++ auxiliary)}
    end
  end
end
