defmodule Aiur.Retention.Catalog do
  @moduledoc "Reports candidates from the shared workspace trash without deleting them."

  alias Aiur.Workspace.Trash

  @spec report(keyword()) :: {:ok, map()} | {:error, term()}
  def report(opts \\ []) do
    reporter = Keyword.get(opts, :report_fun, fn -> Trash.report(Keyword.get(opts, :host)) end)

    case reporter.() do
      {:ok, %{"reclaimable_bytes" => bytes, "rules" => rules, "candidates" => candidates}}
      when is_integer(bytes) and is_map(rules) and is_list(candidates) ->
        {:ok, %{reclaimable_bytes: bytes, rules: rules, candidates: candidates}}

      {:ok, %{reclaimable_bytes: bytes, rules: rules, candidates: candidates}} when is_integer(bytes) and is_map(rules) and is_list(candidates) ->
        {:ok, %{reclaimable_bytes: bytes, rules: rules, candidates: candidates}}

      {:error, reason} ->
        {:error, {:workspace_trash_report_failed, reason}}

      other ->
        {:error, {:unexpected_workspace_trash_report, other}}
    end
  end
end
