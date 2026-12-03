defmodule Aiur.Gateway.PlacementFacts do
  @moduledoc "Packs project capacity into the shared-store heartbeat and reads it for enrolled gateways."

  alias Aiur.Gateway.{Capabilities, Registry}
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Machine.Settings
  alias Aiur.Orchestrator.SnapshotStore
  alias Aiur.Project

  @spec advertise() :: map() | nil
  def advertise do
    with {:ok, settings} <- Settings.get(),
         [_ | _] = capabilities <- Capabilities.configured(settings.gateway),
         {:ok, daemon_key} <- Aiur.Identity.instance_key() do
      projects =
        for {repo, project, priority} <- projects(settings),
            slots = Project.Context.with_project(project, &available_slots/0),
            is_integer(slots),
            into: %{},
            do: {repo, %{"priority" => priority, "slots" => slots}}

      %{"capabilities" => capabilities, "daemon_key" => daemon_key, "projects" => projects}
    else
      _ -> nil
    end
  end

  defp projects(%{projects: []}) do
    for repo when is_binary(repo) <- [GitHubConfig.repo()], do: {String.downcase(repo), nil, nil}
  end

  defp projects(%{projects: entries}) do
    for entry <- entries,
        id = String.downcase(entry.repo),
        %Project{} = project <- [Project.Registry.project(id)],
        do: {id, project, entry.priority}
  end

  defp available_slots do
    with true <- Aiur.Ownership.enabled?(),
         server = Project.whereis(Aiur.Orchestrator),
         {:current, %{globally_paused: false, placement_slots: slots}, _} <- SnapshotStore.read(server, 1_000),
         do: slots
  end

  @spec snapshot() :: map()
  def snapshot do
    {capabilities, priorities} =
      case Settings.get() do
        {:ok, settings} -> {Capabilities.configured(settings.gateway), Map.new(settings.projects, &{String.downcase(&1.repo), &1.priority})}
        {:error, _} -> {[], %{}}
      end

    # The registry's regular reader audits edits. Placement only needs the current pins.
    pins =
      case Registry.load() do
        {:ok, %{peers: enrolled}} ->
          for {_name, %{gateway_id: id}} <- enrolled, is_binary(id), into: MapSet.new(), do: id

        _ ->
          MapSet.new()
      end

    %{capabilities: capabilities, priorities: priorities, pins: pins}
  end

  @spec peers([map()], String.t(), Aiur.Issue.t(), String.t(), MapSet.t()) :: [map()]
  def peers(live, repo, issue, local_id, pins) do
    for row <- live,
        peer = from_heartbeat(row, repo),
        peer.gateway_id != local_id,
        MapSet.member?(pins, peer.gateway_id),
        Aiur.Instance.eligible?(issue, row.instance_id, live) == :eligible,
        do: peer
  end

  defp from_heartbeat(%{metadata: %{"version" => 1, "data" => data}}, repo) when is_map(data) do
    with %{"gateway_id" => id, "gateway_label" => label, "placement" => placement} when is_binary(id) and is_binary(label) <- data,
         %{"daemon_key" => key, "capabilities" => capabilities, "projects" => %{^repo => project}} when is_binary(key) <- placement,
         %{"priority" => priority, "slots" => slots} when is_integer(slots) and slots >= 0 <- project,
         true <- is_nil(priority) or (is_integer(priority) and priority >= 0),
         true <- Capabilities.valid?(capabilities) do
      %{gateway_id: id, gateway_label: label, daemon_key: key, capabilities: capabilities, priority: priority, slots: slots}
    else
      _ -> nil
    end
  end

  defp from_heartbeat(_, _repo), do: nil
end
