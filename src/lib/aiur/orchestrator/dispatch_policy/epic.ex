defmodule Aiur.Orchestrator.DispatchPolicy.Epic do
  @moduledoc false

  alias Aiur.Config
  alias Aiur.Issue

  @spec issue?(Issue.t()) :: boolean()
  def issue?(issue), do: Issue.epic?(issue, configured_epic_label())

  defp configured_epic_label do
    case Config.settings() do
      {:ok, _settings} -> String.downcase(Aiur.GitHub.Config.label_prefix() <> ":epic")
      _ -> "epic"
    end
  rescue
    _ -> "epic"
  end
end
