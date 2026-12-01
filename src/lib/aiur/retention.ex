defmodule Aiur.Retention do
  @moduledoc "Retention reports for auxiliary data; workspace trash is managed by Aiur.Workspace.Trash."

  alias Aiur.Config
  alias Aiur.Retention.{Catalog, Hook, Logs, Policy, Prewarm}

  @spec report(keyword()) :: {:ok, map()} | {:error, term()}
  def report(opts \\ []) do
    settings = Keyword.get(opts, :settings, Config.settings!())

    with {:ok, report} <- Catalog.report(opts),
         report <- with_auxiliary_candidates(report, settings, opts),
         {:ok, extension} <- Hook.run(settings.retention.hook, :report, policy_document(settings.retention)) do
      {:ok, Map.put(report, :extension, extension)}
    end
  end

  @spec apply(keyword()) :: {:ok, map()} | {:error, term()}
  def apply(opts \\ []) do
    settings = Keyword.get(opts, :settings, Config.settings!())

    if settings.retention.enabled and settings.retention.mode == "apply" do
      with {:ok, report} <- report(opts),
           {:ok, extension} <- Hook.run(settings.retention.hook, :apply, policy_document(settings.retention)) do
        {:ok, Map.put(report, :extension, extension)}
      end
    else
      report(opts)
    end
  end

  defp policy_document(retention), do: Map.from_struct(retention)

  defp with_auxiliary_candidates(report, settings, opts) do
    now = Keyword.get(opts, :now, DateTime.utc_now())

    candidates =
      report.candidates ++
        Logs.candidates(settings.retention.log_days, now, opts) ++
        Prewarm.candidates(settings.retention.prewarm_days, now, Keyword.put(opts, :prewarm_enabled?, settings.prewarm.enabled))

    Policy.report(candidates)
  end
end
