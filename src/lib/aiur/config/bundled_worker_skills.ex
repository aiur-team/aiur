defmodule Aiur.Config.BundledWorkerSkills do
  @moduledoc false

  @manifest Path.expand("../../../../.claude/skills/compound-engineering.skills", __DIR__)
  @external_resource Path.relative_to(@manifest, File.cwd!(), force: true)
  @compound_engineering @manifest |> File.read!() |> String.split(~r/\s+/, trim: true)

  # Executor-only skills are left out of the bundle installed into issue workspaces.
  @aiur ~w(aiur-agent aiur-command aiur-debug aiur-experiment design-import)

  @spec names() :: [String.t()]
  def names, do: @aiur ++ @compound_engineering

  @spec compound_engineering() :: [String.t()]
  def compound_engineering, do: @compound_engineering
end
